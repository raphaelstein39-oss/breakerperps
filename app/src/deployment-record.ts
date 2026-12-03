// deployments/mainnet.json, read at build time (SPEC.md section 11b). The
// glob matches nothing while the file is missing, so the build still works;
// a zero-byte or incomplete file parses as "not deployed".

import { parseDeploymentRecord, type DeploymentRecord } from "../../packages/core/src/deployment";

const files = import.meta.glob("../../deployments/mainnet.json", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export const deploymentRecord: DeploymentRecord | null = parseDeploymentRecord(Object.values(files)[0]);
