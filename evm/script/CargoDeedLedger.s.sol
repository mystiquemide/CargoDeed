// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {CargoDeedLedger} from "../src/CargoDeedLedger.sol";

/// Deploys CargoDeedLedger, the EVM-lane-only CargoDeed.
contract DeployCargoDeedLedger is Script {
    function run() external {
        vm.startBroadcast(vm.envUint("PRIVATE_KEY"));
        CargoDeedLedger ledger = new CargoDeedLedger();
        vm.stopBroadcast();
        console.log("CargoDeedLedger", address(ledger));
    }
}
