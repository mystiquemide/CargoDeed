// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CargoDeedCore} from "../../src/CargoDeedCore.sol";
import {FakePQC, FakeBridge} from "./Fakes.sol";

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
        deed = _deploy();
        vm.deal(buyer, 1_000_000 ether);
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

    function _lock(uint256 id, address who, uint256 price) internal {
        vm.prank(who);
        deed.lock{value: price}(id);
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
