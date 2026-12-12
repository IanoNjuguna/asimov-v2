import { Console } from "@/components/console";
import { SetupPanel } from "@/components/setup";
import { providerSetting } from "@/lib/config";

/**
 * The console when there is a provider, the setup screen when there is not.
 *
 * Deciding here keeps the boundary honest: without a provider the page contains
 * no balance, no stream, and no button that could pretend to sign something.
 */
export default function Page() {
  const setting = providerSetting();
  return setting.kind === "none" ? <SetupPanel /> : <Console />;
}
