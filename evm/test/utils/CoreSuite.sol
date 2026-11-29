// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CargoDeedCore} from "../../src/CargoDeedCore.sol";
import {DeedTest} from "./DeedTest.sol";

/// Behaviour every CargoDeed contract must have, whichever lane holds the
/// title. Runs against CargoDeedHouse and CargoDeedLedger.
abstract contract CoreSuite is DeedTest {
    // ------------------------------------------------------------------ issue

    function test_IssueRecordsTheDeed() public {
        uint256 id = _issue();
        assertEq(id, 1);
        (address c, address h, bool surrendered) = deed.deeds(1);
        assertEq(c, carrier);
        assertEq(h, exporter);
        assertFalse(surrendered);
        assertEq(deed.nonces(carrier), 1);
        assertEq(deed.deedCount(), 1);
    }

    function test_IssueRefusesAClassicalOnlySignature() public {
        CargoDeedCore.Shipment memory s = _shipment();
        // An ordinary 65-byte secp256k1 signature: what a stolen classical key gives.
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(0xA11CE, keccak256(deed.issueMessage(s, carrier, exporter)));
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(s, carrier, exporter, abi.encodePacked(r, ss, v));
    }

    function test_IssueRefusesTheWrongSigner() public {
        CargoDeedCore.Shipment memory s = _shipment();
        bytes memory exporterSig = _sig(EXPORTER_KEY, deed.issueMessage(s, carrier, exporter));
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(s, carrier, exporter, exporterSig);
    }

    function test_IssueNeedsARegisteredAndProvenKey() public {
        CargoDeedCore.Shipment memory s = _shipment();
        address stranger = makeAddr("stranger");
        vm.expectRevert(abi.encodeWithSelector(CargoDeedCore.KeyNotRegistered.selector, stranger));
        deed.issue(s, stranger, exporter, hex"00");

        pqc.setKey(stranger, hex"0bad", false);
        bytes memory sig = _sig(hex"0bad", deed.issueMessage(s, stranger, exporter));
        vm.expectRevert(abi.encodeWithSelector(CargoDeedCore.KeyNotProven.selector, stranger));
        deed.issue(s, stranger, exporter, sig);
    }

    function test_IssueRefusesZeroAddresses() public {
        CargoDeedCore.Shipment memory s = _shipment();
        vm.expectRevert(CargoDeedCore.BadAddress.selector);
        deed.issue(s, carrier, address(0), hex"00");
        vm.expectRevert(CargoDeedCore.BadAddress.selector);
        deed.issue(s, address(0), exporter, hex"00");
    }

    function test_IssueSignatureWorksOnce() public {
        CargoDeedCore.Shipment memory s = _shipment();
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        deed.issue(s, carrier, exporter, sig);
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(s, carrier, exporter, sig);
    }

    function test_IssueSignatureCoversEveryField() public {
        CargoDeedCore.Shipment memory s = _shipment();
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        // Change the goods after the carrier signed.
        s.goods = "Cocoa beans, grade 2, 1000 bags";
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(s, carrier, exporter, sig);
        // Or the documents.
        s = _shipment();
        s.docsHash = keccak256("other documents");
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(s, carrier, exporter, sig);
        // Or the first holder.
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(_shipment(), carrier, buyer, sig);
    }

    function test_IssueRefusesJsonInjectionAndBadIdentifiers() public {
        string[6] memory bad = ['x"},"fail":{"', "back\\slash", "", " leading", "trailing ", "tab\there"];
        for (uint256 i; i < bad.length; ++i) {
            CargoDeedCore.Shipment memory s = _shipment();
            s.goods = bad[i];
            bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
            vm.expectRevert(CargoDeedCore.BadField.selector);
            deed.issue(s, carrier, exporter, sig);
        }
        CargoDeedCore.Shipment memory t = _shipment("BL#1", "C1");
        bytes memory sig2 = _sig(CARRIER_KEY, deed.issueMessage(t, carrier, exporter));
        vm.expectRevert(CargoDeedCore.BadField.selector);
        deed.issue(t, carrier, exporter, sig2);
    }

    // ------------------------------------------------------------------- lock

    function test_LockRules() public {
        uint256 id = _issue();
        _fund(exporter, 1 ether);
        _prepareLock(exporter, 1 ether);
        vm.expectRevert(CargoDeedCore.BuyerIsHolder.selector);
        deed.lock{value: _lockValue(1 ether)}(id, 1 ether);

        _lock(id, buyer, 1 ether);
        _prepareLock(buyer, 1 ether);
        vm.expectRevert(CargoDeedCore.OfferExists.selector);
        deed.lock{value: _lockValue(1 ether)}(id, 1 ether);

        _prepareLock(buyer, 1 ether);
        vm.expectRevert(CargoDeedCore.UnknownDeed.selector);
        deed.lock{value: _lockValue(1 ether)}(99, 1 ether);
        assertEq(deed.totalLocked(), 1 ether);
    }

    function test_LockNeedsTheExactPayment() public {
        uint256 id = _issue();
        if (_useToken()) {
            // QOR sent alongside a token payment is refused.
            vm.deal(buyer, 1 ether);
            _prepareLock(buyer, 1 ether);
            vm.expectRevert(CargoDeedCore.BadPayment.selector);
            deed.lock{value: 1}(id, 1 ether);
            // No allowance: the token transfer fails, nothing is locked.
            vm.prank(buyer);
            usd.approve(address(deed), 0);
            vm.prank(buyer);
            vm.expectRevert();
            deed.lock(id, 1 ether);
        } else {
            vm.prank(buyer);
            vm.expectRevert(CargoDeedCore.BadPayment.selector);
            deed.lock{value: 1 ether - 1}(id, 1 ether);
        }
        (address b,,) = deed.offers(id);
        assertEq(b, address(0));
        assertEq(deed.totalLocked(), 0);
    }

    // ----------------------------------------------------------------- settle

    function test_SettlePaysTheExporterAndMovesTheTitle() public {
        uint256 id = _issue();
        uint256 before = _bal(exporter);
        _lock(id, buyer, 5 ether);
        _settle(id, EXPORTER_KEY);

        assertEq(_bal(exporter), before + 5 ether);
        assertEq(_bal(address(deed)), 0);
        assertEq(deed.totalLocked(), 0);
        assertEq(_holder(id), buyer);
        (address offerBuyer,,) = deed.offers(id);
        assertEq(offerBuyer, address(0));
    }

    function test_EndorsementCannotBeReplayedOnANewOffer() public {
        uint256 id = _issue();
        _lock(id, buyer, 1 ether);
        bytes memory sig = _sig(EXPORTER_KEY, deed.endorseMessage(id));
        vm.warp(block.timestamp + deed.OFFER_TTL() + 1);
        vm.expectRevert(CargoDeedCore.OfferExpired.selector);
        deed.settle(id, sig);
        vm.prank(buyer);
        deed.refund(id);

        // A new offer at a lower price: the old endorsement does not fit it.
        address cheap = makeAddr("cheap");
        _fund(cheap, 1 ether);
        _lock(id, cheap, 0.1 ether);
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.settle(id, sig);
    }

    function test_SettleNeedsTheHoldersKeyNotTheBuyers() public {
        uint256 id = _issue();
        _lock(id, buyer, 1 ether);
        bytes memory buyerSig = _sig(BUYER_KEY, deed.endorseMessage(id));
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.settle(id, buyerSig);
    }

    function test_SettleWithoutAnOffer() public {
        uint256 id = _issue();
        vm.expectRevert(CargoDeedCore.NoOffer.selector);
        deed.settle(id, hex"00");
    }

    function test_ResaleChain() public {
        // exporter -> buyer -> second buyer, each step paid and signed.
        uint256 id = _issue();
        _lock(id, buyer, 3 ether);
        _settle(id, EXPORTER_KEY);
        address second = makeAddr("second");
        pqc.setKey(second, hex"c0ffee04", true);
        _fund(second, 10 ether);
        uint256 before = _bal(buyer);
        _lock(id, second, 4 ether);
        _settle(id, BUYER_KEY);
        assertEq(_holder(id), second);
        assertEq(_bal(buyer), before + 4 ether);
    }

    // ----------------------------------------------------------------- refund

    function test_RefundOnlyAfterExpiryAndOnlyToTheBuyer() public {
        uint256 id = _issue();
        _lock(id, buyer, 2 ether);
        vm.prank(buyer);
        vm.expectRevert(CargoDeedCore.OfferLive.selector);
        deed.refund(id);

        vm.warp(block.timestamp + deed.OFFER_TTL() + 1);
        vm.prank(relayer);
        vm.expectRevert(CargoDeedCore.NotBuyer.selector);
        deed.refund(id);

        uint256 before = _bal(buyer);
        vm.prank(buyer);
        deed.refund(id);
        assertEq(_bal(buyer), before + 2 ether);
        assertEq(deed.totalLocked(), 0);

        vm.prank(buyer);
        vm.expectRevert(CargoDeedCore.NoOffer.selector);
        deed.refund(id);
    }

    // -------------------------------------------------------------- surrender

    function test_SurrenderIsTerminal() public {
        uint256 id = _issue();
        _lock(id, buyer, 1 ether);
        _settle(id, EXPORTER_KEY);
        _surrender(id, BUYER_KEY);
        (,, bool surrendered) = deed.deeds(id);
        assertTrue(surrendered);

        _prepareLock(buyer, 1 ether);
        vm.expectRevert(CargoDeedCore.DeedSurrendered.selector);
        deed.lock{value: _lockValue(1 ether)}(id, 1 ether);
        vm.expectRevert(CargoDeedCore.DeedSurrendered.selector);
        deed.surrender(id, hex"00");
    }

    function test_SurrenderNeedsTheHolder() public {
        uint256 id = _issue();
        bytes memory carrierSig = _sig(CARRIER_KEY, deed.surrenderMessage(id));
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.surrender(id, carrierSig);
    }

    function test_SurrenderWaitsForALiveOffer() public {
        uint256 id = _issue();
        _lock(id, buyer, 1 ether);
        bytes memory sig = _sig(EXPORTER_KEY, deed.surrenderMessage(id));
        vm.expectRevert(CargoDeedCore.OfferLive.selector);
        deed.surrender(id, sig);
    }

    // ------------------------------------------------------------------- fuzz

    /// Any price is paid in full to the holder, nothing stays behind.
    function testFuzz_SettleConservesValue(uint128 price) public {
        price = uint128(bound(price, 0, 1_000_000 ether));
        uint256 id = _issue();
        uint256 before = _bal(exporter);
        _lock(id, buyer, price);
        _settle(id, EXPORTER_KEY);
        assertEq(_bal(exporter) - before, price);
        assertEq(_bal(address(deed)), 0);
        assertEq(deed.totalLocked(), 0);
    }

    /// A signature made over any other message never authorises the issue.
    function testFuzz_ForeignSignatureRefused(bytes memory otherMessage) public {
        CargoDeedCore.Shipment memory s = _shipment();
        bytes memory real = deed.issueMessage(s, carrier, exporter);
        vm.assume(keccak256(otherMessage) != keccak256(real));
        bytes memory sig = _sig(CARRIER_KEY, otherMessage);
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(s, carrier, exporter, sig);
    }

    /// Random bytes are never a valid signature.
    function testFuzz_RandomSignatureRefused(bytes memory junk) public {
        CargoDeedCore.Shipment memory s = _shipment();
        vm.expectRevert(CargoDeedCore.BadPqcSignature.selector);
        deed.issue(s, carrier, exporter, junk);
    }

    /// Identifiers are accepted only from the allowed alphabet.
    function testFuzz_IdentifierAlphabet(bytes1 ch) public {
        bool allowed = (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch == "-"
            || ch == "." || ch == "/" || ch == " ";
        CargoDeedCore.Shipment memory s = _shipment(string(abi.encodePacked("BL", ch, "1")), "C1");
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        if (!allowed) vm.expectRevert(CargoDeedCore.BadField.selector);
        deed.issue(s, carrier, exporter, sig);
    }
}
