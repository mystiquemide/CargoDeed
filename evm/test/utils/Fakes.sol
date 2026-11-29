// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// Stand-in for the QoreChain PQC precompiles (0x0A01 verify, 0x0A02 keys).
/// Foundry's local EVM has neither, so the tests etch this at both addresses.
/// A "valid ML-DSA-87 signature" here is keccak256(pubkey, message), which
/// only a test that knows the registered key and the exact message can make.
/// Real ML-DSA-87 signatures are checked against the real precompile on the
/// testnet by `pnpm deed selftest`.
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

/// A minimal stablecoin standing in for fUSD (6 decimals) in tests.
contract MockUSD {
    string public constant name = "Fest USD";
    string public constant symbol = "fUSD";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}
