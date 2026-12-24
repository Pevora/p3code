import { createCodebaseMapEnvironmentAtoms } from "@t3tools/client-runtime/state/codebase-map";

import { connectionAtomRuntime } from "../connection/runtime";

export const codebaseMapEnvironment = createCodebaseMapEnvironmentAtoms(connectionAtomRuntime);
