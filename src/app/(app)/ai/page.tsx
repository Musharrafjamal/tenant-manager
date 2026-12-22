import type { Metadata } from "next";
import { AiScreen } from "./ai-screen";

export const metadata: Metadata = { title: "Connect an AI app" };

export default function AiPage() {
  return <AiScreen />;
}
