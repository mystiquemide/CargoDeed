// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {CargoDeedCore} from "./CargoDeedCore.sol";

/// @title CargoDeedLedger
/// @notice CargoDeed on the EVM lane alone. The same signatures, payment and
/// atomic settlement as CargoDeedHouse, with the title registry kept in this
/// contract and enforcing the same rules as the Native `cargodeed-registry`:
/// a bill of lading number is used once, ever; a container carries at most
/// one live deed; a surrendered deed never moves again.
contract CargoDeedLedger is CargoDeedCore {
    uint256 public constant MAX_HISTORY = 32;

    struct Record {
        string blNumber;
        string container;
        string goods;
        string quantity;
        string portLoad;
        string portDischarge;
        bytes32 docsHash;
        uint64 issuedAt;
    }

    struct Transfer {
        address from;
        address to;
        uint128 price;
        uint64 at;
    }

    mapping(uint256 => Record) private records;
    mapping(uint256 => Transfer[]) private histories;
    /// keccak256(bill number, upper case) => deed id, kept forever.
    mapping(bytes32 => uint256) public deedByBl;
    /// keccak256(container, upper case) => live deed id, cleared on surrender.
    mapping(bytes32 => uint256) public liveByContainer;

    constructor(address payToken_) CargoDeedCore(payToken_) {}

    error DuplicateBl(string blNumber);
    error ContainerLive(string container);
    error HistoryFull(uint256 id);

    function record(uint256 id) external view returns (Record memory) {
        return records[id];
    }

    function history(uint256 id) external view returns (Transfer[] memory) {
        return histories[id];
    }

    function idByBl(string calldata blNumber) external view returns (uint256) {
        return deedByBl[keccak256(bytes(_ident(blNumber)))];
    }

    function _recordIssue(uint256 id, Shipment calldata s, address, address) internal override {
        string memory bl = _ident(s.blNumber);
        string memory container = _ident(s.container);
        bytes32 blKey = keccak256(bytes(bl));
        bytes32 cKey = keccak256(bytes(container));
        if (deedByBl[blKey] != 0) revert DuplicateBl(bl);
        if (liveByContainer[cKey] != 0) revert ContainerLive(container);
        deedByBl[blKey] = id;
        liveByContainer[cKey] = id;
        records[id] = Record({
            blNumber: bl,
            container: container,
            goods: _text(s.goods),
            quantity: _ident(s.quantity),
            portLoad: _ident(s.portLoad),
            portDischarge: _ident(s.portDischarge),
            docsHash: s.docsHash,
            issuedAt: uint64(block.timestamp)
        });
    }

    function _recordTransfer(uint256 id, address from, address to, uint128 price) internal override {
        if (histories[id].length >= MAX_HISTORY) revert HistoryFull(id);
        histories[id].push(Transfer({from: from, to: to, price: price, at: uint64(block.timestamp)}));
    }

    function _recordSurrender(uint256 id, address) internal override {
        delete liveByContainer[keccak256(bytes(records[id].container))];
    }
}
