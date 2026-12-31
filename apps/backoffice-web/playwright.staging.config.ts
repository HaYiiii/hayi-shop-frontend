import { stagingConfig } from "./e2e/staging/setup";

/** Staff suites against the deployed staging Backoffice (FE #152); see docs/e2e-staging.md. */
export default stagingConfig("backoffice", process.env.E2E_BACKOFFICE_URL);
