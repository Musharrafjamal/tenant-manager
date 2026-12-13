import type { Metadata } from "next";
import { HomeScreen } from "./home-screen";

export const metadata: Metadata = { title: "Rooms" };

export default function RoomsPage() {
  return <HomeScreen />;
}
