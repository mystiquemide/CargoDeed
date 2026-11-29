// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CargoDeedHouse} from "../src/CargoDeedHouse.sol";

/// Stand-in for the QoreChain PQC precompiles (0x0A01 verify, 0x0A02 keys).
/// Foundry's local EVM has neither, so the tests etch this at both addresses.
/// A "valid ML-DSA-87 signature" here is keccak256(pubkey, message), which
/// only a test that knows the registered key and the exact message can make.
contract FakePQC {
    struct Key {
        bool registered;
        bool proven;
        bytes pubkey;
    }

    mapping(address => Key) public keys;

    function setKey(address a, bytes calldata pubkey, bool proven) external {
        keys[a] = Key(true, proven, pubkey);
    }

    function pqcKeyStatus(address a) external view returns (bool, uint8, bytes memory, bool) {
        Key storage k = keys[a];
        return (k.registered, 1, k.pubkey, k.proven);
    }

    function pqcVerify(bytes calldata pubkey, bytes calldata sig, bytes calldata message) external pure returns (bool) {
        return sig.length == 32 && bytes32(sig) == keccak256(abi.encode(pubkey, message));
    }
}

/// Stand-in for the CrossVM bridge at 0x0901: records the payload, can refuse
/// (like a Native error) or be inactive (empty success, like an old node).
contract FakeBridge {
    bytes public lastPayload;
    string public lastTarget;
    uint256 public calls;
    bool public refuse;
    bool public inactive;

    function setRefuse(bool r) external {
        refuse = r;
    }

    function setInactive(bool i) external {
        inactive = i;
    }

    fallback(bytes calldata data) external returns (bytes memory) {
        (uint8 vm, string memory target, bytes memory payload) = abi.decode(data[4:], (uint8, string, bytes));
        require(vm == 1, "vm");
        if (refuse) revert("native refused");
        if (inactive) return "";
        lastTarget = target;
        lastPayload = payload;
        calls += 1;
        return abi.encode(bytes('{"ok":true}'));
    }
}

contract CargoDeedHouseTest is Test {
    CargoDeedHouse house;
    FakePQC pqc;
    FakeBridge bridge;

    string constant REGISTRY = "qor1registryxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
    address carrier = makeAddr("carrier");
    address exporter = makeAddr("exporter");
    address buyer = makeAddr("buyer");
    address relayer = makeAddr("relayer");
    bytes constant CARRIER_KEY = hex"c0ffee01";
    bytes constant EXPORTER_KEY = hex"c0ffee02";
    bytes constant BUYER_KEY = hex"c0ffee03";
    bytes32 constant DOCS = keccak256("sealed trade documents");

    function setUp() public {
        vm.etch(address(0x0A01), address(new FakePQC()).code);
        vm.etch(address(0x0A02), address(0x0A01).code);
        vm.etch(address(0x0901), address(new FakeBridge()).code);
        bridge = FakeBridge(payable(address(0x0901)));
        // pqcKeyStatus is read at 0x0A02 and pqcVerify at 0x0A01; only the keys
        // need state, and verify is pure.
        pqc = FakePQC(address(0x0A02));
        pqc.setKey(carrier, CARRIER_KEY, true);
        pqc.setKey(exporter, EXPORTER_KEY, true);
        pqc.setKey(buyer, BUYER_KEY, true);
        house = new CargoDeedHouse(REGISTRY);
        vm.deal(buyer, 100 ether);
    }

    function _sig(bytes memory pubkey, bytes memory message) internal pure returns (bytes memory) {
        return abi.encodePacked(keccak256(abi.encode(pubkey, message)));
    }

    function _shipment() internal pure returns (CargoDeedHouse.Shipment memory) {
        return CargoDeedHouse.Shipment({
            blNumber: "MSKU1234567",
            container: "MSKU7654321",
            goods: "Cocoa beans, grade 1, 1000 bags",
            quantity: "62500 KG",
            portLoad: "GHTEM",
            portDischarge: "NLRTM",
            docsHash: DOCS
        });
    }

    function _issue() internal returns (uint256 id) {
        CargoDeedHouse.Shipment memory s = _shipment();
        bytes memory sig = _sig(CARRIER_KEY, house.issueMessage(s, carrier, exporter));
        vm.prank(relayer);
        id = house.issue(s, carrier, exporter, sig);
    }

    function _lockAndSettle(uint256 id, uint256 price) internal {
        vm.prank(buyer);
        house.lock{value: price}(id);
        bytes memory sig = _sig(EXPORTER_KEY, house.endorseMessage(id));
        vm.prank(relayer);
        house.settle(id, sig);
    }

    function _lower(address a) internal pure returns (string memory) {
        return vm.toLowercase(vm.toString(a));
    }

    // ------------------------------------------------------------------ issue

    function test_IssueWritesTheExactNativeMessage() public {
        uint256 id = _issue();
        assertEq(id, 1);
        (address c, address h, bool surrendered) = house.deeds(1);
        assertEq(c, carrier);
        assertEq(h, exporter);
        assertFalse(surrendered);
        assertEq(house.nonces(carrier), 1);
        assertEq(bridge.lastTarget(), REGISTRY);
        string memory expected = string.concat(
            '{"issue":{"id":1,"bl_number":"MSKU1234567","container":"MSKU7654321",',
            '"goods":"Cocoa beans, grade 1, 1000 bags","quantity":"62500 KG","port_load":"GHTEM",',
            '"port_discharge":"NLRTM","docs_hash":"',
            vm.replace(vm.toString(DOCS), "0x", ""),
            '","carrier":"',
            _lower(carrier),
            '","holder":"',
            _lower(exporter),
            '"}}'
        );
        assertEq(string(bridge.lastPayload()), expected);
    }

    function test_IssueRefusesAClassicalOnlySignature() public {
        CargoDeedHouse.Shipment memory s = _shipment();
        // An ordinary 65-byte secp256k1 signature: what a stolen classical key gives.
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(0xA11CE, keccak256(house.issueMessage(s, carrier, exporter)));
        vm.expectRevert(CargoDeedHouse.BadPqcSignature.selector);
        house.issue(s, carrier, exporter, abi.encodePacked(r, ss, v));
    }

    function test_IssueRefusesTheWrongSigner() public {
        CargoDeedHouse.Shipment memory s = _shipment();
        bytes memory exporterSig = _sig(EXPORTER_KEY, house.issueMessage(s, carrier, exporter));
        vm.expectRevert(CargoDeedHouse.BadPqcSignature.selector);
        house.issue(s, carrier, exporter, exporterSig);
    }

    function test_IssueNeedsARegisteredAndProvenKey() public {
        CargoDeedHouse.Shipment memory s = _shipment();
        address stranger = makeAddr("stranger");
        vm.expectRevert(abi.encodeWithSelector(CargoDeedHouse.KeyNotRegistered.selector, stranger));
        house.issue(s, stranger, exporter, hex"00");

        pqc.setKey(stranger, hex"0bad", false);
        bytes memory sig = _sig(hex"0bad", house.issueMessage(s, stranger, exporter));
        vm.expectRevert(abi.encodeWithSelector(CargoDeedHouse.KeyNotProven.selector, stranger));
        house.issue(s, stranger, exporter, sig);
    }

    function test_IssueSignatureWorksOnce() public {
        CargoDeedHouse.Shipment memory s = _shipment();
        bytes memory sig = _sig(CARRIER_KEY, house.issueMessage(s, carrier, exporter));
        house.issue(s, carrier, exporter, sig);
        vm.expectRevert(CargoDeedHouse.BadPqcSignature.selector);
        house.issue(s, carrier, exporter, sig);
    }

    function test_IssueRefusesJsonInjection() public {
        CargoDeedHouse.Shipment memory s = _shipment();
        s.goods = 'x"},"fail":{"';
        bytes memory sig = _sig(CARRIER_KEY, house.issueMessage(s, carrier, exporter));
        vm.expectRevert(CargoDeedHouse.BadField.selector);
        house.issue(s, carrier, exporter, sig);
    }

    // ----------------------------------------------------------------- settle

    function test_SettlePaysTheExporterAndMovesTheTitle() public {
        uint256 id = _issue();
        uint256 before = exporter.balance;
        _lockAndSettle(id, 5 ether);

        assertEq(exporter.balance, before + 5 ether);
        assertEq(address(house).balance, 0);
        (, address holder,) = house.deeds(id);
        assertEq(holder, buyer);
        (address offerBuyer,,) = house.offers(id);
        assertEq(offerBuyer, address(0));
        assertEq(
            string(bridge.lastPayload()),
            string.concat(
                '{"transfer":{"id":1,"from":"', _lower(exporter), '","to":"', _lower(buyer), '","price":"5000000000000000000"}}'
            )
        );
    }

    function test_SettleIsUndoneWhenTheNativeSideRefuses() public {
        uint256 id = _issue();
        vm.prank(buyer);
        house.lock{value: 5 ether}(id);
        bytes memory sig = _sig(EXPORTER_KEY, house.endorseMessage(id));
        uint256 before = exporter.balance;

        bridge.setRefuse(true);
        vm.expectRevert();
        house.settle(id, sig);

        // Nothing moved: no payment, no title change, the offer still stands.
        assertEq(exporter.balance, before);
        (, address holder,) = house.deeds(id);
        assertEq(holder, exporter);
        (address offerBuyer, uint128 price,) = house.offers(id);
        assertEq(offerBuyer, buyer);
        assertEq(price, 5 ether);

        // Once the Native side accepts, the same signature settles.
        bridge.setRefuse(false);
        house.settle(id, sig);
        (, holder,) = house.deeds(id);
        assertEq(holder, buyer);
    }

    function test_EndorsementCannotBeReplayedOnANewOffer() public {
        uint256 id = _issue();
        vm.prank(buyer);
        house.lock{value: 1 ether}(id);
        bytes memory sig = _sig(EXPORTER_KEY, house.endorseMessage(id));
        // The buyer walks away after expiry and takes the money back.
        vm.warp(block.timestamp + house.OFFER_TTL() + 1);
        vm.expectRevert(CargoDeedHouse.OfferExpired.selector);
        house.settle(id, sig);
        vm.prank(buyer);
        house.refund(id);

        // A new offer at a lower price: the old endorsement does not fit it.
        address cheap = makeAddr("cheap");
        vm.deal(cheap, 1 ether);
        vm.prank(cheap);
        house.lock{value: 0.1 ether}(id);
        vm.expectRevert(CargoDeedHouse.BadPqcSignature.selector);
        house.settle(id, sig);
    }

    function test_SettleNeedsTheHoldersKeyNotTheBuyers() public {
        uint256 id = _issue();
        vm.prank(buyer);
        house.lock{value: 1 ether}(id);
        bytes memory buyerSig = _sig(BUYER_KEY, house.endorseMessage(id));
        vm.expectRevert(CargoDeedHouse.BadPqcSignature.selector);
        house.settle(id, buyerSig);
    }

    function test_LockRules() public {
        uint256 id = _issue();
        vm.deal(exporter, 1 ether);
        vm.prank(exporter);
        vm.expectRevert(CargoDeedHouse.BuyerIsHolder.selector);
        house.lock{value: 1 ether}(id);

        vm.prank(buyer);
        house.lock{value: 1 ether}(id);
        vm.prank(buyer);
        vm.expectRevert(CargoDeedHouse.OfferExists.selector);
        house.lock{value: 1 ether}(id);

        vm.expectRevert(CargoDeedHouse.UnknownDeed.selector);
        house.lock{value: 1 ether}(99);
    }

    function test_RefundOnlyAfterExpiryAndOnlyToTheBuyer() public {
        uint256 id = _issue();
        vm.prank(buyer);
        house.lock{value: 2 ether}(id);
        vm.prank(buyer);
        vm.expectRevert(CargoDeedHouse.OfferLive.selector);
        house.refund(id);

        vm.warp(block.timestamp + house.OFFER_TTL() + 1);
        vm.prank(relayer);
        vm.expectRevert(CargoDeedHouse.NotBuyer.selector);
        house.refund(id);

        uint256 before = buyer.balance;
        vm.prank(buyer);
        house.refund(id);
        assertEq(buyer.balance, before + 2 ether);
    }

    // -------------------------------------------------------------- surrender

    function test_SurrenderIsTerminal() public {
        uint256 id = _issue();
        _lockAndSettle(id, 1 ether);
        bytes memory sig = _sig(BUYER_KEY, house.surrenderMessage(id));
        house.surrender(id, sig);
        (,, bool surrendered) = house.deeds(id);
        assertTrue(surrendered);
        assertEq(
            string(bridge.lastPayload()), string.concat('{"surrender":{"id":1,"holder":"', _lower(buyer), '"}}')
        );

        vm.prank(buyer);
        vm.expectRevert(CargoDeedHouse.DeedSurrendered.selector);
        house.lock{value: 1 ether}(id);
    }

    function test_SurrenderWaitsForALiveOffer() public {
        uint256 id = _issue();
        vm.prank(buyer);
        house.lock{value: 1 ether}(id);
        bytes memory sig = _sig(EXPORTER_KEY, house.surrenderMessage(id));
        vm.expectRevert(CargoDeedHouse.OfferLive.selector);
        house.surrender(id, sig);
    }

    // ----------------------------------------------------------------- bridge

    function test_ProbeAtomicityAlwaysReverts() public {
        bridge.setRefuse(true);
        vm.expectRevert();
        house.probeAtomicity();
        assertEq(house.deedCount(), 0);
    }

    function test_InactiveBridgeIsAnError() public {
        bridge.setInactive(true);
        CargoDeedHouse.Shipment memory s = _shipment();
        bytes memory sig = _sig(CARRIER_KEY, house.issueMessage(s, carrier, exporter));
        vm.expectRevert(CargoDeedHouse.BridgeNotActive.selector);
        house.issue(s, carrier, exporter, sig);
    }
}
