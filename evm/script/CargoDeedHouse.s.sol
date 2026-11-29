// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {CargoDeedHouse} from "../src/CargoDeedHouse.sol";

/// Deploys CargoDeedHouse pointing at the Native registry. The registry's
/// address is known before it exists (instantiate2): `cd ../native && pnpm predict`.
contract DeployCargoDeedHouse is Script {
    function run() external {
        string memory registry = vm.envString("REGISTRY_CONTRACT");
        vm.startBroadcast(vm.envUint("PRIVATE_KEY"));
        CargoDeedHouse house = new CargoDeedHouse(registry, vm.envOr("PAY_TOKEN", address(0)));
        vm.stopBroadcast();
        console.log("CargoDeedHouse", address(house));
        console.log("registry", registry);
        console.log("payToken", address(house.payToken()));
    }
}
