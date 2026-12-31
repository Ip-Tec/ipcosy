import type { Metadata } from "next";
import { HowItWorks } from "@/components/tour/how-it-works";

export const metadata: Metadata = {
  title: "How IP~Cosy works",
  description: "Short guides to chats, anonymous messages, groups, My AI and Premium on IP~Cosy.",
};

export default function TutorialPage() {
  return <HowItWorks />;
}
