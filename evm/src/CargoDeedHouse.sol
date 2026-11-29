// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CargoDeedCore} from "./CargoDeedCore.sol";

/// @title CargoDeedHouse
/// @notice CargoDeed across two lanes. The payment and the ML-DSA-87 checks
/// are here, on the EVM lane. The title's registry of record is the Native
/// (CosmWasm) contract `cargodeed-registry`, written through the CrossVM
/// bridge at 0x...0901 inside the same transaction. If the Native side refuses
/// (a cloned bill, a stale holder), the whole transaction reverts, payment
/// included; if the EVM side reverts, the Native write is undone.
contract CargoDeedHouse is CargoDeedCore {
    /// The CrossVM bridge precompile.
    address public constant BRIDGE = 0x0000000000000000000000000000000000000901;
    /// Target VM 1 = QoreChain Native (CosmWasm).
    uint8 public constant NATIVE = 1;

    /// The Native registry (qor1...). Governance allowlists it for the bridge.
    string public registry;

    error BridgeCallFailed(bytes reason);
    error BridgeNotActive();

    constructor(string memory registry_, address payToken_) CargoDeedCore(payToken_) {
        registry = registry_;
    }

    /// Atomicity proof: a state change here, then the Native registry refuses,
    /// so the whole transaction is undone. Always reverts.
    function probeAtomicity() external {
        deedCount += 1;
        _callNative(bytes('{"fail":{}}'));
    }

    function _recordIssue(uint256 id, Shipment calldata s, address carrier, address holder) internal override {
        _callNative(
            bytes(
                string.concat(
                    '{"issue":{"id":',
                    _uint(id),
                    ',"bl_number":"',
                    _ident(s.blNumber),
                    '","container":"',
                    _ident(s.container),
                    '","goods":"',
                    _text(s.goods),
                    '","quantity":"',
                    _ident(s.quantity),
                    '","port_load":"',
                    _ident(s.portLoad),
                    '","port_discharge":"',
                    _ident(s.portDischarge),
                    '","docs_hash":"',
                    _hex(abi.encodePacked(s.docsHash)),
                    '","carrier":"',
                    _addr(carrier),
                    '","holder":"',
                    _addr(holder),
                    '"}}'
                )
            )
        );
    }

    function _recordTransfer(uint256 id, address from, address to, uint128 price) internal override {
        _callNative(
            bytes(
                string.concat(
                    '{"transfer":{"id":',
                    _uint(id),
                    ',"from":"',
                    _addr(from),
                    '","to":"',
                    _addr(to),
                    '","price":"',
                    _uint(price),
                    '"}}'
                )
            )
        );
    }

    function _recordSurrender(uint256 id, address holder) internal override {
        _callNative(bytes(string.concat('{"surrender":{"id":', _uint(id), ',"holder":"', _addr(holder), '"}}')));
    }

    function _callNative(bytes memory payload) private returns (bytes memory) {
        (bool ok, bytes memory ret) =
            BRIDGE.call(abi.encodeWithSignature("executeCrossVMCall(uint8,string,bytes)", NATIVE, registry, payload));
        if (!ok) revert BridgeCallFailed(ret);
        // Where the precompile is not active, the call "succeeds" with no data.
        if (ret.length == 0) revert BridgeNotActive();
        if (ret.length >= 64 && uint256(bytes32(ret)) == 32) return abi.decode(ret, (bytes));
        return ret;
    }

    function _uint(uint256 v) private pure returns (string memory) {
        if (v == 0) return "0";
        uint256 len;
        for (uint256 t = v; t != 0; t /= 10) ++len;
        bytes memory out = new bytes(len);
        for (; v != 0; v /= 10) out[--len] = bytes1(uint8(48 + (v % 10)));
        return string(out);
    }

    function _addr(address a) private pure returns (string memory) {
        return string.concat("0x", _hex(abi.encodePacked(a)));
    }

    function _hex(bytes memory b) private pure returns (string memory) {
        bytes memory digits = "0123456789abcdef";
        bytes memory out = new bytes(b.length * 2);
        for (uint256 i; i < b.length; ++i) {
            out[2 * i] = digits[uint8(b[i]) >> 4];
            out[2 * i + 1] = digits[uint8(b[i]) & 0x0f];
        }
        return string(out);
    }
}
