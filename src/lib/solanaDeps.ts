// @solana/web3.js, @solana/spl-token and @pm-amm/sdk are installed in server/ and are CommonJS-friendly.
// Loading them through createRequire keeps root unit tests and the server resolving the same copies
// (two copies of web3.js break `PublicKey instanceof`).

import { createRequire } from "node:module";

const require = createRequire(new URL("../../server/package.json", import.meta.url));

export const web3: any = require("@solana/web3.js");
export function splToken(): any { return require("@solana/spl-token"); }
export function pmAmm(): any { return require("@pm-amm/sdk"); }
export function pmAmmMath(): any { return require("@pm-amm/sdk/math"); }
