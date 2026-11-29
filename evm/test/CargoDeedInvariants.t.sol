// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CargoDeedCore} from "../src/CargoDeedCore.sol";
import {CargoDeedLedger} from "../src/CargoDeedLedger.sol";
import {FakePQC, FakeBridge} from "./utils/Fakes.sol";

/// Drives random sequences of issue, lock, settle, refund and surrender by
/// several parties, all with valid signatures, so the fuzzer explores the
/// reachable states rather than signature failures.
contract Handler is Test {
    CargoDeedLedger public deed;
    FakePQC pqc;
    address[4] public actors;
    bytes[4] keys;
    uint256 public bills;
    uint256 public settled;
    uint256 public refunded;
    uint256 public surrendered;

    constructor(CargoDeedLedger d, FakePQC p) {
        deed = d;
        pqc = p;
        for (uint256 i; i < 4; ++i) {
            actors[i] = makeAddr(string.concat("actor", vm.toString(i)));
            keys[i] = abi.encodePacked("key", i);
            pqc.setKey(actors[i], keys[i], true);
            vm.deal(actors[i], 1_000 ether);
        }
    }

    function _sig(uint256 who, bytes memory message) internal view returns (bytes memory) {
        return abi.encodePacked(keccak256(abi.encode(keys[who], message)));
    }

    function _who(address a) internal view returns (uint256) {
        for (uint256 i; i < 4; ++i) if (actors[i] == a) return i;
        revert("unknown");
    }

    function issue(uint256 carrierSeed, uint256 holderSeed) external {
        uint256 c = carrierSeed % 4;
        uint256 h = holderSeed % 4;
        bills += 1;
        CargoDeedCore.Shipment memory s = CargoDeedCore.Shipment({
            blNumber: string.concat("BL", vm.toString(bills)),
            container: string.concat("C", vm.toString(bills)),
            goods: "Cashew nuts, W320",
            quantity: "18000 KG",
            portLoad: "CIABJ",
            portDischarge: "AEJEA",
            docsHash: keccak256(abi.encode(bills))
        });
        deed.issue(s, actors[c], actors[h], _sig(c, deed.issueMessage(s, actors[c], actors[h])));
    }

    function lock(uint256 idSeed, uint256 buyerSeed, uint96 price) external {
        if (deed.deedCount() == 0) return;
        uint256 id = idSeed % deed.deedCount() + 1;
        (, address holder, bool gone) = deed.deeds(id);
        (address existing,,) = deed.offers(id);
        address b = actors[buyerSeed % 4];
        if (gone || existing != address(0) || b == holder) return;
        uint256 p = uint256(price) % 50 ether;
        vm.prank(b);
        deed.lock{value: p}(id, uint128(p));
    }

    function settle(uint256 idSeed) external {
        if (deed.deedCount() == 0) return;
        uint256 id = idSeed % deed.deedCount() + 1;
        (, address holder, bool gone) = deed.deeds(id);
        (address b,,) = deed.offers(id);
        if (gone || b == address(0)) return;
        deed.settle(id, _sig(_who(holder), deed.endorseMessage(id)));
        settled += 1;
    }

    function refund(uint256 idSeed) external {
        if (deed.deedCount() == 0) return;
        uint256 id = idSeed % deed.deedCount() + 1;
        (address b,,) = deed.offers(id);
        if (b == address(0)) return;
        vm.warp(block.timestamp + deed.OFFER_TTL() + 1);
        vm.prank(b);
        deed.refund(id);
        refunded += 1;
    }

    function surrender(uint256 idSeed) external {
        if (deed.deedCount() == 0) return;
        uint256 id = idSeed % deed.deedCount() + 1;
        (, address holder, bool gone) = deed.deeds(id);
        (address b,,) = deed.offers(id);
        if (gone || b != address(0)) return;
        deed.surrender(id, _sig(_who(holder), deed.surrenderMessage(id)));
        surrendered += 1;
    }

    function actor(uint256 i) external view returns (address) {
        return actors[i];
    }
}

contract CargoDeedInvariantsTest is Test {
    CargoDeedLedger deed;
    Handler handler;

    function setUp() public {
        vm.etch(address(0x0A01), address(new FakePQC()).code);
        vm.etch(address(0x0A02), address(0x0A01).code);
        vm.etch(address(0x0901), address(new FakeBridge()).code);
        deed = new CargoDeedLedger(address(0));
        handler = new Handler(deed, FakePQC(address(0x0A02)));
        targetContract(address(handler));
    }

    /// The contract holds exactly the locked payments, never more, never less.
    function invariant_BalanceEqualsLockedPayments() public view {
        assertEq(address(deed).balance, deed.totalLocked());
    }

    /// totalLocked is the sum of the open offers.
    function invariant_TotalLockedIsTheSumOfOffers() public view {
        uint256 sum;
        for (uint256 id = 1; id <= deed.deedCount(); ++id) {
            (, uint128 price,) = deed.offers(id);
            sum += price;
        }
        assertEq(sum, deed.totalLocked());
    }

    /// Every issued deed has a holder, and a surrendered deed has no open offer.
    function invariant_DeedsAreConsistent() public view {
        for (uint256 id = 1; id <= deed.deedCount(); ++id) {
            (address carrier, address holder, bool gone) = deed.deeds(id);
            assertTrue(carrier != address(0) && holder != address(0));
            (address b,,) = deed.offers(id);
            if (gone) assertEq(b, address(0));
            assertEq(deed.idByBl(deed.record(id).blNumber), id);
        }
    }

    /// No value is created: what the actors hold plus what the contract holds
    /// is what they started with.
    function invariant_NoValueCreatedOrLost() public view {
        uint256 total = address(deed).balance;
        for (uint256 i; i < 4; ++i) total += handler.actor(i).balance;
        assertEq(total, 4_000 ether);
    }
}
