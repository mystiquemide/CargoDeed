/** pnpm predict - print the registry address before it exists. */
import { account } from "./chain.js";
import { registryAddress } from "./addresses.js";

const acc = await account();
console.log(registryAddress(acc.cosmos));
