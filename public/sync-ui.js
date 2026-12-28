'use strict';
(() => {
  const dialog=$('#syncDialog'), header=$('#syncButton'), mergeDialog=$('#mergeDialog');
  const messages = {
    waiting:['连接中','正在连接云端','本机可以照常计时。'],
    busy:['同步中','正在同步','正在合并这台设备和云端的记录。'],
    pending:['待同步','更改已保存在本机','网络可用时，拾时会自动同步。'],
    synced:['已同步','已同步','手机和电脑登录同一账号，即可查看已保存的记录。'],
    signin:['需登录','登录后继续同步','请使用创建拾时的 ChatGPT 账号登录。本机记录会保留。'],
    account:['账号有变','请切回原账号','此浏览器已经关联另一个账号。为了避免混合记录，同步已暂停。'],
    offline:['离线','暂时无法连接','本机可以继续学习。联网后打开拾时会自动重试。'],
    server:['待重试','云端暂不可用','请稍后重试。本机的更改将在恢复连接后自动同步。'],
    invalid:['请检查','记录格式不兼容','已停止本次同步。请下载本机备份，确认两端已更新后再试。'],
    storage:['存储异常','无法读取本机记录','请恢复浏览器存储权限，或用原来的浏览器打开。暂时无法保存或同步。'],
    space:['未保存','设备存储空间不足','请立即导出完整备份，释放设备空间。刚才的更改尚未保存。'],
    capacity:['超出容量','云端记录过大','本机记录仍在，请先导出备份，再处理超出容量的记录。']
  };
  const notice=document.createElement('div');
  notice.id='syncAlert';
  notice.hidden=true;
  notice.setAttribute('role','alert');
  const alertText=document.createElement('span');
  const emergency=document.createElement('button');
  emergency.type='button';
  emergency.textContent='下载完整备份';
  emergency.onclick=()=>backupNow();
  const alertAction=document.createElement('button');
  alertAction.type='button';
  alertAction.textContent='查看详情';
  notice.append(alertText,alertAction,emergency);
  $('#reminder').before(notice);

  const output=$('#mergeStatus');
  let receipt='', migrationHidden=false, current='waiting', currentOwner=false;
  try {migrationHidden=sessionStorage.getItem('shishi.hideMigration')==='1';} catch {}
  const counts=(n,m)=>n+' 条学习记录、'+m+' 项计划';
  function setOutput(text) {
    if (output.textContent!==text) output.textContent=text;
  }
  function update({status,lastSync,dirty,verified}) {
    current=status;
    currentOwner=verified;
    const ready=status==='synced' && !dirty;
    const empty=ready && !data.sessions.length;
    const blank=empty && !data.tasks.length;
    const total=counts(data.sessions.length,data.tasks.length);
    let [label,headline,message]=messages[status] || messages.server;
    if (ready) {
      if (blank) {
        label='已连接';
        headline='云端暂无记录';
        message='旧版记录保存在原来的浏览器里。请在有记录的电脑上先迁移一次。';
      } else {
        message='云端共 '+total+'。'+(empty?'如果记录还在旧版，请先迁移。':'手机和电脑登录同一账号即可查看。');
      }
    }
    const tip=$('#migrationTip');
    if (ready) tip.hidden=migrationHidden || !empty;
    else if (status!=='busy' || data.sessions.length) tip.hidden=true;
    if (receipt) {
      if (ready) {
        setOutput('云端已收到合并结果，当前共 '+total+'。在手机上打开云端版即可查看。');
        receipt='';
      } else if (status!=='busy') {
        setOutput(receipt+' 已保存在本机，等待上传。'+(status==='pending'?'':message));
      }
    }
    if (mergeDialog.open && staged) {
      try {refreshPreview();}
      catch {
        $('#confirmMerge').disabled=true;
        $('#mergeWarning').hidden=false;
        $('#mergeWarning').textContent='暂时无法核对本机记录，请取消后检查同步状态。';
      }
    }
    const error=!['synced','busy','waiting','pending'].includes(status);
    const critical=['account','storage','space','capacity','invalid','signin'].includes(status);
    header.dataset.state=error?'error':(blank?'connected':status);
    header.title='云同步与设备 · '+label;
    header.setAttribute('aria-label',header.title);
    $('#syncShort').textContent=label;
    $('#syncHeadline').textContent=headline;
    $('#syncWhen').textContent=lastSync?(blank?'最近检查 ':'最近同步 ')+new Date(lastSync).toLocaleString('zh-CN',{
      month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false
    }):dirty?'本机有待同步的记录':'等待首次同步';
    $('#syncMessage').textContent=message;
    $('#syncNow').disabled=status==='busy'||status==='storage';
    $('#syncLogin').hidden=status!=='signin';
    $('#syncNow').hidden=status==='signin';
    $('#deviceNote').textContent=error?headline+'。'+message:'计时进度保留在本机，学习记录与计划自动同步。';
    $('#deviceNote').toggleAttribute('data-warning',error);
    notice.hidden=!critical;
    emergency.hidden=!['space','capacity','invalid'].includes(status);
    if (critical) alertText.textContent=headline+'。'+message;
  }

  let prompt=null;
  const mobileLayout=()=>matchMedia('(max-width:600px)').matches || /Android|HarmonyOS|iPhone|Mobile/i.test(navigator.userAgent);
  const installed=()=>matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
  function showDialog() {
    $('#copyResult').textContent='';
    if (!receipt && !dialog.open) setOutput('');
    const isMobile=mobileLayout();
    const code=$('#phoneCode');
    code.hidden=true;
    $('#deviceTitle').textContent=isMobile?'在其他设备上打开':'在手机上打开';
    $('#deviceHelp').textContent=isMobile?'复制网址，在电脑上用同一个 ChatGPT 账号打开。':'用手机扫码，在浏览器中登录同一个 ChatGPT 账号。';
    if (!isMobile) {
      try {code.hidden=!globalThis.drawShishiCode(code);} catch {}
      if (code.hidden) $('#deviceHelp').textContent='复制网址，在手机上用同一个 ChatGPT 账号打开。';
    }
    $('#installHelp').textContent=installed()?'拾时已在独立窗口中打开。':
      '华为浏览器中，打开菜单，选择「添加至桌面」。';
    $('#installApp').hidden=installed() || !prompt;
    if (!dialog.open) {dialog.showModal();dialog.scrollTop=0;}
  }
  window.addEventListener('beforeinstallprompt',e=>{
    e.preventDefault();
    prompt=e;
    $('#installApp').hidden=installed();
  });
  window.addEventListener('appinstalled',()=>{
    prompt=null;
    $('#installApp').hidden=true;
    $('#installHelp').textContent='拾时已安装，可以从应用列表打开。';
  });
  $('#installApp').onclick=async()=>{
    if(!prompt) return;
    try {await prompt.prompt(); await prompt.userChoice;} catch {}
    prompt=null;
    $('#installApp').hidden=true;
  };
  header.onclick=alertAction.onclick=$('#syncFooter').onclick=showDialog;
  $('#closeSync').onclick=()=>dialog.close();
  function guideMigration() {
    if (document.querySelector('dialog[open]')) return false;
    showDialog();
    $('#migrationHelp').open=true;
    const button=$('#mergeFileBtn');
    button.focus();
    button.scrollIntoView({block:'center'});
    return true;
  }
  function fromLegacyLink() {
    if (location.hash!=='#migrate' || !guideMigration()) return;
    // Consume only this exact route. No file access, upload or automatic merge.
    history.replaceState(history.state,'',location.pathname+location.search);
  }
  window.addEventListener('hashchange',fromLegacyLink);
  $('#guideMigration').onclick=guideMigration;
  $('#dismissMigration').onclick=()=>{
    migrationHidden=true;
    $('#migrationTip').hidden=true;
    try {sessionStorage.setItem('shishi.hideMigration','1');} catch {}
  };
  $('#syncNow').onclick=()=>ShishiCloud.sync(true);
  $('#copyLink').onclick=async()=>{
    const address=location.origin+'/';
    try {await navigator.clipboard.writeText(address); $('#copyResult').textContent='网址已复制';}
    catch {$('#copyResult').textContent=address;}
  };

  const input=$('#mergeFile');
  $('#mergeFileBtn').onclick=()=>input.click();
  $('#importBackup').onclick=()=>{showDialog();input.click();};
  new MutationObserver(()=>{ if(output.textContent && dialog.open && !mergeDialog.open) output.scrollIntoView({block:'nearest'}); })
    .observe(output,{childList:true});
  let staged=null, selection=0;
  const blocked=()=>['storage','space','invalid','capacity','account','signin'].includes(current) || !currentOwner;
  function refreshPreview() {
    const diff=ShishiCloud.previewBackup(staged);
    const n=staged.sessions.length, m=staged.tasks.length;
    const duplicates=n+m-diff.sessions-diff.tasks;
    const date=calendarDayKey(staged.lastBackup);
    $('#mergeSummary').textContent=date+' 的备份含 '+counts(n,m)+'，共 '+pieTime(sumDuration(staged.sessions))+'。';
    $('#mergeDiff').textContent=!diff.changed?'没有需要补充的内容。':
      (diff.sessions+diff.tasks?'预计新增 '+counts(diff.sessions,diff.tasks)+'。':'只补充缺少的设置。')+
      (duplicates?'将跳过 '+duplicates+' 条重复或已删除的内容。':'');
    let warning='';
    if (blocked()) warning=!currentOwner && ['busy','waiting'].includes(current)?'正在核对云端账号，请稍等。':
        !currentOwner && current==='offline'?'本次打开后还没核对账号。请先联网，再确认合并。':(messages[current]||messages.server)[2];
    else if (staged.timer?.accumulated>0 && (staged.timer.mode==='stopwatch' || staged.timer.phase==='work')) {
      warning='备份中有 '+pieTime(staged.timer.accumulated)+' 未保存的计时，本次不会计入。在旧版结束并保存后，可再次导出合并。';
    } else if (!n) warning='这份备份没有学习记录。请确认旧版页面能看到记录，再下载最新备份。';
    else if (current==='offline') warning='当前离线，合并后先保存在本机，联网后才会上传。';
    $('#mergeWarning').hidden=!warning;
    $('#mergeWarning').textContent=warning;
    $('#confirmMerge').disabled=blocked();
    $('#confirmMerge').textContent=diff.changed?'确认合并':'完成';
  }
  dialog.addEventListener('close',()=>{selection++;});
  input.onchange=async()=>{
    const file=input.files?.[0];
    input.value='';
    if(!file || !dialog.open || mergeDialog.open) return;
    const token=++selection;
    try {
      const text=await file.text();
      if (token!==selection || !dialog.open) return;
      staged=readBackup(text);
      refreshPreview();
      if (!receipt) setOutput('');
      mergeDialog.showModal();
    } catch {
      if (token!==selection) return;
      staged=null;
      setOutput(current==='storage'?messages.storage[2]:'文件无效。请从旧版「数据统计」下载完整 JSON 备份，不能使用 Excel 报表。');
    }
  };
  $('#cancelMerge').onclick=()=>mergeDialog.close();
  mergeDialog.addEventListener('close',()=>{staged=null;});
  $('#confirmMerge').onclick=()=>{
    if (!staged || blocked() || !mergeDialog.open) return;
    const n=data.sessions.length, m=data.tasks.length;
    try {
      const changed=ShishiCloud.importBackup(staged);
      $('#migrationHelp').open=false;
      if (changed) {
        const dc=data.sessions.length-n, dt=data.tasks.length-m;
        receipt=dc+dt?'已新增 '+counts(dc,dt)+'。':'已补充缺少的设置。';
        setOutput(receipt+' 已保存在本机，等待上传。');
      } else if (!receipt) {
        setOutput('没有需要补充的内容，重复或已删除的记录已跳过。');
      }
    } catch (error) {
      setOutput(error.code==='space'?'本机空间不足，未完成合并。请保留备份，释放空间后重试。':
        '无法完成合并。请检查同步状态和备份文件。');
    }
    mergeDialog.close();
    output.scrollIntoView({block:'nearest'});
  };

  window.addEventListener('DOMContentLoaded',()=>{
    ShishiCloud.start(update,()=>{
      if(document.activeElement!==$('#goalInput')) $('#goalInput').value=data.goal;
      renderAll();
      if ($('#focusView').open) refreshFocus();
    });
    fromLegacyLink();
    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(reg=>{
        const updateOffline=()=>{
          const ready=reg.active && reg.active.state==='activated';
          $('#offlineInfo').textContent=ready?'离线资源已就绪。断网时可以继续使用，恢复网络后打开拾时会自动同步。':'正在准备离线资源。请保持联网，准备完成后再尝试离线打开。';
        };
        updateOffline();
        navigator.serviceWorker.ready.then(()=> {
          updateOffline();
          if(!reg.active) $('#offlineInfo').textContent='离线资源已就绪。重新打开拾时后可离线使用。';
        });
        const installing=reg.installing;
        installing?.addEventListener('statechange',()=>{
          if(installing.state==='redundant' && !reg.active) $('#offlineInfo').textContent='未能准备离线资源，请在联网时重新打开。';
          else updateOffline();
        });
      }).catch(()=>{$('#offlineInfo').textContent='此浏览器未能启用离线打开。当前页面的修改会先保存在本机。';});
    } else $('#offlineInfo').textContent='此浏览器暂不支持离线打开。已打开的页面仍可在本机保存更改。';
  });
})();
