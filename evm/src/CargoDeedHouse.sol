// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// QoreChain post-quantum precompiles (active on the qorechain-diana testnet).
interface IQorePQC {
    /// ML-DSA-87 (FIPS 204) verification: 2592-byte key, 4627-byte signature.
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external
        view
        returns (bool valid);

    /// The ML-DSA-87 key an account registered on chain.
    function pqcKeyStatus(address account)
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven);
}

/// @title CargoDeedHouse
/// @notice Post-quantum electronic bills of lading. A CargoDeed is the title to
/// one shipment. Its registry of record is the Native (CosmWasm) contract
/// `cargodeed-registry`, which this contract controls through the CrossVM
/// bridge at 0x...0901.
///
/// Every title action needs an ML-DSA-87 signature from the right party,
/// checked on chain with `pqcVerify` against the key that party registered on
/// chain (read from `pqcKeyStatus` every time, never stored here):
///   - issue:     signed by the carrier
///   - settle:    signed by the current holder (the endorsement)
///   - surrender: signed by the current holder
///
/// Anyone may submit a signed action (a relayer, a bot, the party itself):
/// the signature authorises it, not the sender. A stolen or quantum-broken
/// secp256k1 key alone moves nothing.
///
/// `settle` pays the holder on the EVM lane and moves the title on the Native
/// lane in one transaction. If either side fails, both are undone.
contract CargoDeedHouse {
    IQorePQC internal constant PQC_VERIFY = IQorePQC(0x0000000000000000000000000000000000000a01);
    IQorePQC internal constant PQC_KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);
    /// The CrossVM bridge precompile.
    address public constant BRIDGE = 0x0000000000000000000000000000000000000901;
    /// Target VM 1 = QoreChain Native (CosmWasm).
    uint8 public constant NATIVE = 1;
    /// How long a buyer's locked payment waits for the endorsement.
    uint64 public constant OFFER_TTL = 1 days;

    /// The Native registry (qor1...). Governance allowlists it for the bridge.
    string public registry;

    struct Shipment {
        string blNumber;
        string container;
        string goods;
        string quantity;
        string portLoad;
        string portDischarge;
        bytes32 docsHash;
    }

    struct Deed {
        address carrier;
        address holder;
        bool surrendered;
    }

    struct Offer {
        address buyer;
        uint128 price;
        uint64 expires;
    }

    /// Mirror of the Native registry, updated in the same transactions.
    mapping(uint256 => Deed) public deeds;
    mapping(uint256 => Offer) public offers;
    /// Per-signer nonce: every signature works once.
    mapping(address => uint256) public nonces;
    uint256 public deedCount;

    uint256 private locked = 1;

    event Issued(uint256 indexed id, address indexed carrier, address indexed holder, string blNumber, bytes32 docsHash);
    event Locked(uint256 indexed id, address indexed buyer, uint256 price, uint64 expires);
    event Settled(uint256 indexed id, address indexed from, address indexed to, uint256 price);
    event Surrendered(uint256 indexed id, address indexed holder);
    event Refunded(uint256 indexed id, address indexed buyer, uint256 price);

    error KeyNotRegistered(address account);
    error KeyNotProven(address account);
    error BadPqcSignature();
    error BadField();
    error BadAddress();
    error UnknownDeed();
    error DeedSurrendered();
    error OfferExists();
    error NoOffer();
    error OfferExpired();
    error OfferLive();
    error NotBuyer();
    error PriceTooHigh();
    error BuyerIsHolder();
    error BridgeCallFailed(bytes reason);
    error BridgeNotActive();
    error TransferFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (locked != 1) revert Reentrancy();
        locked = 2;
        _;
        locked = 1;
    }

    constructor(string memory registry_) {
        registry = registry_;
    }

    // ---------------------------------------------------------------- messages

    /// The exact bytes a carrier signs to issue deed `deedCount + 1`.
    function issueMessage(Shipment calldata s, address carrier, address holder) public view returns (bytes memory) {
        return abi.encode(
            "CargoDeed:issue:v1",
            block.chainid,
            address(this),
            deedCount + 1,
            keccak256(abi.encode(s.blNumber, s.container, s.goods, s.quantity, s.portLoad, s.portDischarge)),
            s.docsHash,
            carrier,
            holder,
            nonces[carrier]
        );
    }

    /// The exact bytes the holder signs to endorse deed `id` to its locked buyer.
    function endorseMessage(uint256 id) public view returns (bytes memory) {
        Deed storage d = deeds[id];
        Offer storage o = offers[id];
        return abi.encode(
            "CargoDeed:endorse:v1", block.chainid, address(this), id, d.holder, o.buyer, o.price, nonces[d.holder]
        );
    }

    /// The exact bytes the holder signs to surrender deed `id` for the cargo.
    function surrenderMessage(uint256 id) public view returns (bytes memory) {
        Deed storage d = deeds[id];
        return abi.encode("CargoDeed:surrender:v1", block.chainid, address(this), id, d.holder, nonces[d.holder]);
    }

    // ----------------------------------------------------------------- actions

    /// Issue a new deed, signed by the carrier with ML-DSA-87.
    function issue(Shipment calldata s, address carrier, address holder, bytes calldata carrierSig)
        external
        nonReentrant
        returns (uint256 id)
    {
        if (carrier == address(0) || holder == address(0)) revert BadAddress();
        _verify(carrier, carrierSig, issueMessage(s, carrier, holder));

        id = ++deedCount;
        deeds[id] = Deed({carrier: carrier, holder: holder, surrendered: false});

        _callNative(
            bytes(
                string.concat(
                    '{"issue":{"id":',
                    _uint(id),
                    ',"bl_number":"',
                    _field(s.blNumber, 32),
                    '","container":"',
                    _field(s.container, 32),
                    '","goods":"',
                    _field(s.goods, 140),
                    '","quantity":"',
                    _field(s.quantity, 32),
                    '","port_load":"',
                    _field(s.portLoad, 32),
                    '","port_discharge":"',
                    _field(s.portDischarge, 32),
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
        emit Issued(id, carrier, holder, s.blNumber, s.docsHash);
    }

    /// Lock the payment for a deed. The holder then has OFFER_TTL to endorse.
    function lock(uint256 id) external payable nonReentrant {
        Deed storage d = _live(id);
        if (offers[id].buyer != address(0)) revert OfferExists();
        if (msg.value > type(uint128).max) revert PriceTooHigh();
        if (msg.sender == d.holder) revert BuyerIsHolder();
        uint64 expires = uint64(block.timestamp) + OFFER_TTL;
        offers[id] = Offer({buyer: msg.sender, price: uint128(msg.value), expires: expires});
        emit Locked(id, msg.sender, msg.value, expires);
    }

    /// The holder's ML-DSA-87 endorsement: pay the holder and move the title to
    /// the buyer, on both VMs, in this one transaction.
    function settle(uint256 id, bytes calldata holderSig) external nonReentrant {
        Deed storage d = _live(id);
        Offer memory o = offers[id];
        if (o.buyer == address(0)) revert NoOffer();
        if (block.timestamp > o.expires) revert OfferExpired();
        address from = d.holder;
        _verify(from, holderSig, endorseMessage(id));

        delete offers[id];
        d.holder = o.buyer;

        _callNative(
            bytes(
                string.concat(
                    '{"transfer":{"id":',
                    _uint(id),
                    ',"from":"',
                    _addr(from),
                    '","to":"',
                    _addr(o.buyer),
                    '","price":"',
                    _uint(o.price),
                    '"}}'
                )
            )
        );
        emit Settled(id, from, o.buyer, o.price);

        (bool ok,) = payable(from).call{value: o.price}("");
        if (!ok) revert TransferFailed();
    }

    /// The holder surrenders the deed to collect the cargo. Terminal.
    function surrender(uint256 id, bytes calldata holderSig) external nonReentrant {
        Deed storage d = _live(id);
        if (offers[id].buyer != address(0)) revert OfferLive();
        address holder = d.holder;
        _verify(holder, holderSig, surrenderMessage(id));
        d.surrendered = true;
        _callNative(bytes(string.concat('{"surrender":{"id":', _uint(id), ',"holder":"', _addr(holder), '"}}')));
        emit Surrendered(id, holder);
    }

    /// The buyer takes the payment back once the offer expired unsettled.
    function refund(uint256 id) external nonReentrant {
        Offer memory o = offers[id];
        if (o.buyer == address(0)) revert NoOffer();
        if (msg.sender != o.buyer) revert NotBuyer();
        if (block.timestamp <= o.expires) revert OfferLive();
        delete offers[id];
        emit Refunded(id, o.buyer, o.price);
        (bool ok,) = payable(o.buyer).call{value: o.price}("");
        if (!ok) revert TransferFailed();
    }

    /// Atomicity proof: a state change here, then the Native registry refuses,
    /// so the whole transaction is undone. Always reverts.
    function probeAtomicity() external {
        deedCount += 1;
        _callNative(bytes('{"fail":{}}'));
    }

    // --------------------------------------------------------------- internals

    function _live(uint256 id) private view returns (Deed storage d) {
        d = deeds[id];
        if (d.holder == address(0)) revert UnknownDeed();
        if (d.surrendered) revert DeedSurrendered();
    }

    /// Check `sig` is `signer`'s ML-DSA-87 signature over `message`, then
    /// spend the signer's nonce. The key comes from the chain's registry.
    function _verify(address signer, bytes calldata sig, bytes memory message) private {
        (bool registered,, bytes memory pubkey, bool proven) = PQC_KEYS.pqcKeyStatus(signer);
        if (!registered || pubkey.length == 0) revert KeyNotRegistered(signer);
        if (!proven) revert KeyNotProven(signer);
        if (!PQC_VERIFY.pqcVerify(pubkey, sig, message)) revert BadPqcSignature();
        nonces[signer] += 1;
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

    /// A field that goes inside a JSON string: 1 to `max` printable ASCII
    /// characters, no quote and no backslash, so it cannot change the message.
    function _field(string calldata s, uint256 max) private pure returns (string memory) {
        bytes calldata b = bytes(s);
        if (b.length == 0 || b.length > max) revert BadField();
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c < 0x20 || c > 0x7e || c == '"' || c == "\\") revert BadField();
        }
        return s;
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
