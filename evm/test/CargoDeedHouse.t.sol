// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CargoDeedCore} from "../src/CargoDeedCore.sol";
import {CargoDeedHouse} from "../src/CargoDeedHouse.sol";
import {CoreSuite} from "./utils/CoreSuite.sol";

/// CargoDeedHouse: the shared behaviour, plus the cross-VM writes.
contract CargoDeedHouseTest is CoreSuite {
    string constant REGISTRY = "qor1l0uehljc7y0eg68s34nx4n350kqz69x8pj88c05lt2qrgqymqdusgwp8z0";

    function _deploy() internal override returns (CargoDeedCore) {
        return new CargoDeedHouse(REGISTRY, _token());
    }

    function house() internal view returns (CargoDeedHouse) {
        return CargoDeedHouse(address(deed));
    }

    function _lower(address a) internal pure returns (string memory) {
        return vm.toLowercase(vm.toString(a));
    }

    function test_IssueWritesTheExactNativeMessage() public {
        CargoDeedCore.Shipment memory s = _shipment("msku1234567", "MSKU7654321");
        _issue(s);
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

    function test_SettleWritesTheExactNativeMessage() public {
        uint256 id = _issue();
        _lock(id, buyer, 5 ether);
        _settle(id, EXPORTER_KEY);
        assertEq(
            string(bridge.lastPayload()),
            string.concat(
                '{"transfer":{"id":1,"from":"', _lower(exporter), '","to":"', _lower(buyer), '","price":"5000000000000000000"}}'
            )
        );
    }

    function test_SurrenderWritesTheExactNativeMessage() public {
        uint256 id = _issue();
        _surrender(id, EXPORTER_KEY);
        assertEq(string(bridge.lastPayload()), string.concat('{"surrender":{"id":1,"holder":"', _lower(exporter), '"}}'));
    }

    function test_OneBridgeCallPerAction() public {
        uint256 id = _issue();
        _lock(id, buyer, 1 ether);
        _settle(id, EXPORTER_KEY);
        _surrender(id, BUYER_KEY);
        assertEq(bridge.calls(), 3);
    }

    function test_IssueIsUndoneWhenTheNativeSideRefuses() public {
        CargoDeedCore.Shipment memory s = _shipment();
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        bridge.setRefuse(true);
        vm.expectRevert();
        deed.issue(s, carrier, exporter, sig);
        assertEq(deed.deedCount(), 0);
        assertEq(deed.nonces(carrier), 0);
        (, address h,) = deed.deeds(1);
        assertEq(h, address(0));
    }

    function test_SettleIsUndoneWhenTheNativeSideRefuses() public {
        uint256 id = _issue();
        _lock(id, buyer, 5 ether);
        bytes memory sig = _sig(EXPORTER_KEY, deed.endorseMessage(id));
        uint256 before = _bal(exporter);

        bridge.setRefuse(true);
        vm.expectRevert();
        deed.settle(id, sig);

        // Nothing moved: no payment, no title change, the offer still stands.
        assertEq(_bal(exporter), before);
        assertEq(_holder(id), exporter);
        (address offerBuyer, uint128 price,) = deed.offers(id);
        assertEq(offerBuyer, buyer);
        assertEq(price, 5 ether);
        assertEq(deed.totalLocked(), 5 ether);
        assertEq(deed.nonces(exporter), 0);

        // Once the Native side accepts, the same signature settles.
        bridge.setRefuse(false);
        deed.settle(id, sig);
        assertEq(_holder(id), buyer);
    }

    function test_SurrenderIsUndoneWhenTheNativeSideRefuses() public {
        uint256 id = _issue();
        bytes memory sig = _sig(EXPORTER_KEY, deed.surrenderMessage(id));
        bridge.setRefuse(true);
        vm.expectRevert();
        deed.surrender(id, sig);
        (,, bool surrendered) = deed.deeds(id);
        assertFalse(surrendered);
    }

    function test_ProbeAtomicityAlwaysReverts() public {
        bridge.setRefuse(true);
        vm.expectRevert();
        house().probeAtomicity();
        assertEq(deed.deedCount(), 0);
    }

    function test_InactiveBridgeIsAnError() public {
        bridge.setInactive(true);
        CargoDeedCore.Shipment memory s = _shipment();
        bytes memory sig = _sig(CARRIER_KEY, deed.issueMessage(s, carrier, exporter));
        vm.expectRevert(CargoDeedHouse.BridgeNotActive.selector);
        deed.issue(s, carrier, exporter, sig);
    }
}

/// The same suite with the price paid in a stablecoin (fUSD).
contract CargoDeedHouseUsdTest is CargoDeedHouseTest {
    function _useToken() internal pure override returns (bool) {
        return true;
    }
}
