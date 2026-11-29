// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CargoDeedCore} from "../../src/CargoDeedCore.sol";
import {FakePQC, FakeBridge, MockUSD} from "./Fakes.sol";

/// Shared setup and helpers. Concrete suites pick the contract under test.
abstract contract DeedTest is Test {
    CargoDeedCore deed;
    FakePQC pqc;
    FakeBridge bridge;

    address carrier = makeAddr("carrier");
    address exporter = makeAddr("exporter");
    address buyer = makeAddr("buyer");
    address relayer = makeAddr("relayer");
    bytes constant CARRIER_KEY = hex"c0ffee01";
    bytes constant EXPORTER_KEY = hex"c0ffee02";
    bytes constant BUYER_KEY = hex"c0ffee03";
    bytes32 constant DOCS = keccak256("sealed trade documents");

    /// The payment token under test: address(0) for QOR, a MockUSD for fUSD.
    MockUSD usd;

    function _useToken() internal view virtual returns (bool) {
        return false;
    }

    function _token() internal view returns (address) {
        return _useToken() ? address(usd) : address(0);
    }

    function _deploy() internal virtual returns (CargoDeedCore);

    function setUp() public virtual {
        vm.etch(address(0x0A01), address(new FakePQC()).code);
        vm.etch(address(0x0A02), address(0x0A01).code);
        vm.etch(address(0x0901), address(new FakeBridge()).code);
        bridge = FakeBridge(payable(address(0x0901)));
        // pqcKeyStatus reads keys at 0x0A02; pqcVerify at 0x0A01 is pure.
        pqc = FakePQC(address(0x0A02));
        pqc.setKey(carrier, CARRIER_KEY, true);
        pqc.setKey(exporter, EXPORTER_KEY, true);
        pqc.setKey(buyer, BUYER_KEY, true);
        if (_useToken()) usd = new MockUSD();
        deed = _deploy();
        _fund(buyer, 1_000_000 ether);
    }

    function _sig(bytes memory pubkey, bytes memory message) internal pure returns (bytes memory) {
        return abi.encodePacked(keccak256(abi.encode(pubkey, message)));
    }

    function _shipment() internal pure returns (CargoDeedCore.Shipment memory) {
        return _shipment("MSKU1234567", "MSKU7654321");
    }

    function _shipment(string memory bl, string memory container) internal pure returns (CargoDeedCore.Shipment memory) {
        return CargoDeedCore.Shipment({
            blNumber: bl,
            container: container,
            goods: "Cocoa beans, grade 1, 1000 bags",
            quantity: "62500 KG",
            portLoad: "GHTEM",
            portDischarge: "NLRTM",
            docsHash: DOCS
        });
    }

    function _issue(CargoDeedCore.Shipment memory s) internal returns (uint256 id) {
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        vm.prank(relayer);
        id = deed.issue(s, carrier, exporter, sig);
    }

    function _issue() internal returns (uint256) {
        return _issue(_shipment());
    }

    /// Give `who` `amount` of the payment currency.
    function _fund(address who, uint256 amount) internal {
        if (_useToken()) usd.mint(who, amount);
        else vm.deal(who, who.balance + amount);
    }

    /// `who`'s balance in the payment currency.
    function _bal(address who) internal view returns (uint256) {
        return _useToken() ? usd.balanceOf(who) : who.balance;
    }

    /// Approve (for a token) and prank, so the next call is `who`'s lock.
    function _prepareLock(address who, uint256 price) internal {
        if (_useToken()) {
            vm.prank(who);
            usd.approve(address(deed), price);
        }
        vm.prank(who);
    }

    function _lockValue(uint256 price) internal view returns (uint256) {
        return _useToken() ? 0 : price;
    }

    function _lock(uint256 id, address who, uint256 price) internal {
        _prepareLock(who, price);
        deed.lock{value: _lockValue(price)}(id, uint128(price));
    }

    function _settle(uint256 id, bytes memory holderKey) internal {
        bytes memory sig = _sig(holderKey, deed.endorseMessage(id));
        vm.prank(relayer);
        deed.settle(id, sig);
    }

    function _surrender(uint256 id, bytes memory holderKey) internal {
        bytes memory sig = _sig(holderKey, deed.surrenderMessage(id));
        deed.surrender(id, sig);
    }

    function _holder(uint256 id) internal view returns (address h) {
        (, h,) = deed.deeds(id);
    }
}
