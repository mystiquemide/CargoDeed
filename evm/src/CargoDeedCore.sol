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

/// The payment token, when the deed is paid in a stablecoin (fUSD on the testnet).
interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title CargoDeedCore
/// @notice Post-quantum electronic bills of lading. A CargoDeed is the title to
/// one shipment.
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
/// The price is paid in `payToken` (an ERC-20 such as fUSD), or in QOR when
/// `payToken` is the zero address.
///
/// This core holds the payment and the signature checks. Where the title is
/// recorded is left to the concrete contract:
///   - CargoDeedHouse writes it to the Native-lane registry through the
///     CrossVM bridge, in the same transaction;
///   - CargoDeedLedger keeps it on the EVM lane.
abstract contract CargoDeedCore {
    IQorePQC internal constant PQC_VERIFY = IQorePQC(0x0000000000000000000000000000000000000a01);
    IQorePQC internal constant PQC_KEYS = IQorePQC(0x0000000000000000000000000000000000000a02);
    /// How long a buyer's locked payment waits for the endorsement.
    uint64 public constant OFFER_TTL = 1 days;
    /// The payment token; address(0) means QOR.
    address public immutable payToken;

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

    mapping(uint256 => Deed) public deeds;
    mapping(uint256 => Offer) public offers;
    /// Per-signer nonce: every signature works once.
    mapping(address => uint256) public nonces;
    uint256 public deedCount;
    /// Sum of all locked payments. The contract's balance never drops below it.
    uint256 public totalLocked;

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
    error BuyerIsHolder();
    error TransferFailed();
    error BadPayment();
    error Reentrancy();

    constructor(address payToken_) {
        payToken = payToken_;
    }

    modifier nonReentrant() {
        if (locked != 1) revert Reentrancy();
        locked = 2;
        _;
        locked = 1;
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
        _recordIssue(id, s, carrier, holder);
        emit Issued(id, carrier, holder, s.blNumber, s.docsHash);
    }

    /// Lock the payment for a deed: `price` in QOR (sent as value) or in the
    /// payment token (approved beforehand). The holder then has OFFER_TTL to endorse.
    function lock(uint256 id, uint128 price) external payable nonReentrant {
        Deed storage d = _live(id);
        if (offers[id].buyer != address(0)) revert OfferExists();
        if (msg.sender == d.holder) revert BuyerIsHolder();
        uint64 expires = uint64(block.timestamp) + OFFER_TTL;
        offers[id] = Offer({buyer: msg.sender, price: price, expires: expires});
        totalLocked += price;
        if (payToken == address(0)) {
            if (msg.value != price) revert BadPayment();
        } else {
            if (msg.value != 0) revert BadPayment();
            _pull(msg.sender, price);
        }
        emit Locked(id, msg.sender, price, expires);
    }

    /// The holder's ML-DSA-87 endorsement: pay the holder and move the title to
    /// the buyer in this one transaction.
    function settle(uint256 id, bytes calldata holderSig) external nonReentrant {
        Deed storage d = _live(id);
        Offer memory o = offers[id];
        if (o.buyer == address(0)) revert NoOffer();
        if (block.timestamp > o.expires) revert OfferExpired();
        address from = d.holder;
        _verify(from, holderSig, endorseMessage(id));

        delete offers[id];
        totalLocked -= o.price;
        d.holder = o.buyer;
        _recordTransfer(id, from, o.buyer, o.price);
        emit Settled(id, from, o.buyer, o.price);
        _pay(from, o.price);
    }

    /// The holder surrenders the deed to collect the cargo. Terminal.
    function surrender(uint256 id, bytes calldata holderSig) external nonReentrant {
        Deed storage d = _live(id);
        if (offers[id].buyer != address(0)) revert OfferLive();
        address holder = d.holder;
        _verify(holder, holderSig, surrenderMessage(id));
        d.surrendered = true;
        _recordSurrender(id, holder);
        emit Surrendered(id, holder);
    }

    /// The buyer takes the payment back once the offer expired unsettled.
    function refund(uint256 id) external nonReentrant {
        Offer memory o = offers[id];
        if (o.buyer == address(0)) revert NoOffer();
        if (msg.sender != o.buyer) revert NotBuyer();
        if (block.timestamp <= o.expires) revert OfferLive();
        delete offers[id];
        totalLocked -= o.price;
        emit Refunded(id, o.buyer, o.price);
        _pay(o.buyer, o.price);
    }

    // ------------------------------------------------------------ title hooks

    function _recordIssue(uint256 id, Shipment calldata s, address carrier, address holder) internal virtual;
    function _recordTransfer(uint256 id, address from, address to, uint128 price) internal virtual;
    function _recordSurrender(uint256 id, address holder) internal virtual;

    // --------------------------------------------------------------- internals

    function _live(uint256 id) internal view returns (Deed storage d) {
        d = deeds[id];
        if (d.holder == address(0)) revert UnknownDeed();
        if (d.surrendered) revert DeedSurrendered();
    }

    /// Pay `amount` of the payment token (or QOR) to `to`.
    function _pay(address to, uint256 amount) private {
        if (payToken == address(0)) {
            (bool ok,) = payable(to).call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            _tokenCall(abi.encodeCall(IERC20.transfer, (to, amount)));
        }
    }

    function _pull(address from, uint256 amount) private {
        _tokenCall(abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
    }

    /// A token call must succeed and return true (or nothing, for older tokens).
    function _tokenCall(bytes memory data) private {
        (bool ok, bytes memory ret) = payToken.call(data);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool))) || (ret.length == 0 && payToken.code.length == 0)) {
            revert TransferFailed();
        }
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

    /// An identifier (bill of lading number, container, port, quantity): 1 to
    /// 32 characters of A-Z, a-z, 0-9, '-', '.', '/', ' '. Returned upper case,
    /// the same rule as the Native registry, so both lanes agree on duplicates.
    function _ident(string calldata s) internal pure returns (string memory) {
        bytes calldata b = bytes(s);
        if (b.length == 0 || b.length > 32) revert BadField();
        bytes memory out = new bytes(b.length);
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c >= "a" && c <= "z") c = bytes1(uint8(c) - 32);
            else if (!((c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c == "-" || c == "." || c == "/" || c == " ")) {
                revert BadField();
            }
            out[i] = c;
        }
        if (out[0] == " " || out[b.length - 1] == " ") revert BadField();
        return string(out);
    }

    /// Free text: 1 to 140 printable ASCII characters, no quote and no
    /// backslash, so it can never change a JSON message it is placed in.
    function _text(string calldata s) internal pure returns (string memory) {
        bytes calldata b = bytes(s);
        if (b.length == 0 || b.length > 140) revert BadField();
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c < 0x20 || c > 0x7e || c == '"' || c == "\\") revert BadField();
        }
        if (b[0] == " " || b[b.length - 1] == " ") revert BadField();
        return s;
    }
}
