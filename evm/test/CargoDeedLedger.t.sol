// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CargoDeedCore} from "../src/CargoDeedCore.sol";
import {CargoDeedLedger} from "../src/CargoDeedLedger.sol";
import {CoreSuite} from "./utils/CoreSuite.sol";

/// CargoDeedLedger: the shared behaviour, plus the EVM-lane registry rules
/// (the same rules the Native registry enforces).
contract CargoDeedLedgerTest is CoreSuite {
    function _deploy() internal override returns (CargoDeedCore) {
        return new CargoDeedLedger(_token());
    }

    function ledger() internal view returns (CargoDeedLedger) {
        return CargoDeedLedger(address(deed));
    }

    function test_RecordKeepsTheShipment() public {
        uint256 id = _issue(_shipment("msku1234567", "msku7654321"));
        CargoDeedLedger.Record memory r = ledger().record(id);
        assertEq(r.blNumber, "MSKU1234567");
        assertEq(r.container, "MSKU7654321");
        assertEq(r.goods, "Cocoa beans, grade 1, 1000 bags");
        assertEq(r.docsHash, DOCS);
        assertEq(ledger().idByBl("Msku1234567"), id);
    }

    function test_ClonedBillIsRefused() public {
        _issue(_shipment("BL1", "C1"));
        CargoDeedCore.Shipment memory s = _shipment("bl1", "C2");
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        vm.expectRevert(abi.encodeWithSelector(CargoDeedLedger.DuplicateBl.selector, "BL1"));
        deed.issue(s, carrier, exporter, sig);
    }

    function test_SecondLiveDeedForAContainerIsRefused() public {
        _issue(_shipment("BL1", "C1"));
        CargoDeedCore.Shipment memory s = _shipment("BL2", "c1");
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        vm.expectRevert(abi.encodeWithSelector(CargoDeedLedger.ContainerLive.selector, "C1"));
        deed.issue(s, carrier, exporter, sig);
    }

    function test_ContainerFreesUpAfterSurrenderButTheBillNever() public {
        uint256 id = _issue(_shipment("BL1", "C1"));
        _surrender(id, EXPORTER_KEY);
        _issue(_shipment("BL2", "C1"));
        CargoDeedCore.Shipment memory s = _shipment("BL1", "C9");
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        vm.expectRevert(abi.encodeWithSelector(CargoDeedLedger.DuplicateBl.selector, "BL1"));
        deed.issue(s, carrier, exporter, sig);
    }

    function test_HistoryRecordsEveryPaidTransfer() public {
        uint256 id = _issue();
        _lock(id, buyer, 3 ether);
        _settle(id, EXPORTER_KEY);
        CargoDeedLedger.Transfer[] memory h = ledger().history(id);
        assertEq(h.length, 1);
        assertEq(h[0].from, exporter);
        assertEq(h[0].to, buyer);
        assertEq(h[0].price, 3 ether);
    }

    function test_HistoryIsBounded() public {
        uint256 id = _issue();
        address[2] memory who = [exporter, buyer];
        bytes[2] memory keys = [EXPORTER_KEY, BUYER_KEY];
        _fund(exporter, 100 ether);
        for (uint256 i; i < 32; ++i) {
            address to = who[(i + 1) % 2];
            _lock(id, to, 0);
            _settle(id, keys[i % 2]);
        }
        assertEq(ledger().history(id).length, 32);
        _lock(id, who[1], 0);
        bytes memory sig = _sig(keys[0], deed.endorseMessage(id));
        vm.expectRevert(abi.encodeWithSelector(CargoDeedLedger.HistoryFull.selector, id));
        deed.settle(id, sig);
    }
}

/// The same suite with the price paid in a stablecoin (fUSD).
contract CargoDeedLedgerUsdTest is CargoDeedLedgerTest {
    function _useToken() internal pure override returns (bool) {
        return true;
    }
}
