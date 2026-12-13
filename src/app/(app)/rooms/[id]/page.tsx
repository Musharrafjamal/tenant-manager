import type { Metadata } from "next";
import { RoomScreen } from "./room-screen";

/** No ids are built ahead; each screen is a light shell, made once and then reused. */
export function generateStaticParams() {
  return [];
}

export const metadata: Metadata = { title: "Room" };

export default async function RoomPage(props: PageProps<"/rooms/[id]">) {
  const { id } = await props.params;
  return <RoomScreen id={id} />;
}
