import { createFileRoute, redirect } from "@tanstack/react-router";

/** Portal entry pages live at /attendance/<portal>/, but the router only knows
 *  the bare paths. Without this, opening a portal link renders the 404 screen
 *  above the app. Send every unknown path home; the home screen picks the
 *  portal from storage. */
export const Route = createFileRoute("/$")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
  component: () => null,
});
