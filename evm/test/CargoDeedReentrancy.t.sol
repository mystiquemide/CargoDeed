// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CargoDeedCore} from "../src/CargoDeedCore.sol";
import {CargoDeedLedger} from "../src/CargoDeedLedger.sol";
import {DeedTest} from "./utils/DeedTest.sol";

/// A holder or buyer that is a contract and tries to re-enter CargoDeed when
/// it receives a payment.
contract Reenterer {
    CargoDeedCore immutable deed;
    uint256 public attempts;
    bool public armed = true;

    constructor(CargoDeedCore d) {
        deed = d;
    }

    function lockOn(uint256 id) external payable {
        deed.lock{value: msg.value}(id, uint128(msg.value));
    }

    function disarm() external {
        armed = false;
    }

    receive() external payable {
        if (!armed) return;
        attempts += 1;
        // Try to take the payment twice, or grab the deed back.
        try deed.refund(1) {}
        catch {
            revert("reentry refused");
        }
    }
}

contract CargoDeedReentrancyTest is DeedTest {
    function _deploy() internal override returns (CargoDeedCore) {
        return new CargoDeedLedger(address(0));
    }

    function test_HolderReenteringOnPaymentUndoesTheSettlement() public {
        Reenterer evil = new Reenterer(deed);
        pqc.setKey(address(evil), hex"e771", true);
        CargoDeedCore.Shipment memory s = _shipment();
        deed.issue(s, carrier, address(evil), _sig(CARRIER_KEY, deed.issueMessage(s, carrier, address(evil))));

        _lock(1, buyer, 2 ether);
        bytes memory sig = _sig(hex"e771", deed.endorseMessage(1));
        vm.expectRevert(CargoDeedCore.TransferFailed.selector);
        deed.settle(1, sig);

        // The re-entry was refused, and the whole settlement undone.
        assertEq(_holder(1), address(evil));
        assertEq(address(deed).balance, 2 ether);
        assertEq(deed.totalLocked(), 2 ether);

        // Once the holder stops attacking, the same signature settles.
        evil.disarm();
        deed.settle(1, sig);
        assertEq(_holder(1), buyer);
        assertEq(address(evil).balance, 2 ether);
    }

    function test_BuyerReenteringOnRefundGetsNothingExtra() public {
        _issue();
        Reenterer evil = new Reenterer(deed);
        vm.deal(address(evil), 0);
        evil.lockOn{value: 1 ether}(1);
        vm.warp(block.timestamp + deed.OFFER_TTL() + 1);

        vm.prank(address(evil));
        vm.expectRevert(CargoDeedCore.TransferFailed.selector);
        deed.refund(1);
        assertEq(address(deed).balance, 1 ether);

        evil.disarm();
        vm.prank(address(evil));
        deed.refund(1);
        assertEq(address(evil).balance, 1 ether);
        assertEq(address(deed).balance, 0);
    }
}
