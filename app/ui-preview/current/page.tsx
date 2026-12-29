import { notFound } from "next/navigation";

import { PreviewScreen } from "../preview-screen";

export default function CurrentDashboardStudy() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <PreviewScreen variant="current" />;
}
