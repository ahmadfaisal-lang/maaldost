import { listRuns } from "@/server/workflows";
import { withSession } from "@/server/http";

export const GET = withSession(async () => ({ runs: await listRuns(200) }));
