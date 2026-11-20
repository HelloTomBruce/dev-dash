import type { Viewport } from "next";
import { RemoteClient } from "@/components/remote/remote-client";

/** 手机远程控制台：配对登录 + 服务启停 + macOS 应用控制 */
export default function RemotePage() {
  return <RemoteClient />;
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#09090b",
};
