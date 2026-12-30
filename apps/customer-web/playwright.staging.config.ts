import { stagingConfig } from "./e2e/staging/setup";

/** Customer suites against the deployed staging web (FE #152); see docs/e2e-staging.md. */
export default stagingConfig("customer", process.env.E2E_CUSTOMER_URL);
