import type { GatewayService } from "./contract";
import { OpenwaGatewayService } from "./openwa/service";
import { GowaGatewayService } from "./gowa/service";

const openwaService = new OpenwaGatewayService();
const gowaService = new GowaGatewayService();

export function getGatewayService(backend: "openwa" | "gowa" = "openwa"): GatewayService {
  if (backend === "gowa") return gowaService;
  return openwaService;
}
