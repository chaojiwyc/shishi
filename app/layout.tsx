import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "拾时",
  description: "考研倒计时、专注计时、学习计划和科目统计。",
  icons: {icon: "/favicon.svg", apple: "/apple-touch-icon.png"},
  manifest: "/manifest.webmanifest"
};

export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
