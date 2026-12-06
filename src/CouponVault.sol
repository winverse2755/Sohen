// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract CouponVault is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Resolution {
        bytes32 caseId;
        uint256 version;
        bytes32 cashReference;
        bytes32 couponId;
        address token;
        uint256 amount;
        bytes32 registerHash;
        bytes32 evidenceHash;
        uint256 expiry;
    }

    error Unauthorized();
    error InvalidResolution();
    error AlreadySettled();

    bytes32 public constant RESOLUTION_TYPEHASH = keccak256(
        "Resolution(bytes32 caseId,uint256 version,bytes32 cashReference,bytes32 couponId,address token,uint256 amount,bytes32 registerHash,bytes32 evidenceHash,uint256 expiry)"
    );
    uint256 public constant TOTAL = 2_000e6;
    uint256 public constant HOLDER_A_AMOUNT = 1_200e6;
    uint256 public constant HOLDER_B_AMOUNT = 800e6;
    address public immutable GOVERNED_ACCOUNT;
    IERC20 public immutable TOKEN;
    address public immutable REVIEWER;
    address public immutable HOLDER_A;
    address public immutable HOLDER_B;
    bytes32 public immutable COUPON_ID;
    bytes32 public immutable REGISTER_HASH;
    bool public paid;
    mapping(bytes32 => bool) public usedCases;
    mapping(bytes32 => bool) public usedCashReferences;

    event Settled(
        bytes32 indexed caseId,
        bytes32 indexed couponId,
        bytes32 indexed cashReference,
        bytes32 resolutionHash,
        address token,
        address holderA,
        address holderB,
        uint256 amountA,
        uint256 amountB
    );

    constructor(address account, address cash, address approver, address recipientA, address recipientB, bytes32 coupon)
        EIP712("Sohen", "1")
    {
        if (
            account == address(0) || cash == address(0) || approver == address(0) || recipientA == address(0)
                || recipientB == address(0) || recipientA == recipientB || coupon == bytes32(0)
        ) {
            revert InvalidResolution();
        }
        GOVERNED_ACCOUNT = account;
        TOKEN = IERC20(cash);
        REVIEWER = approver;
        HOLDER_A = recipientA;
        HOLDER_B = recipientB;
        COUPON_ID = coupon;
        REGISTER_HASH = keccak256(abi.encode(recipientA, uint256(60), recipientB, uint256(40)));
    }

    function resolutionDigest(Resolution memory r) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(RESOLUTION_TYPEHASH, r)));
    }

    function settle(Resolution calldata r, bytes calldata signature) external nonReentrant {
        if (msg.sender != GOVERNED_ACCOUNT) revert Unauthorized();
        if (paid || usedCases[r.caseId] || usedCashReferences[r.cashReference]) revert AlreadySettled();
        if (
            r.version != 1 || r.caseId == bytes32(0) || r.cashReference == bytes32(0) || r.evidenceHash == bytes32(0)
                || r.couponId != COUPON_ID || r.token != address(TOKEN) || r.amount != TOTAL
                || r.registerHash != REGISTER_HASH || r.expiry < block.timestamp
        ) revert InvalidResolution();
        bytes32 digest = resolutionDigest(r);
        if (ECDSA.recover(digest, signature) != REVIEWER) revert InvalidResolution();
        paid = true;
        usedCases[r.caseId] = true;
        usedCashReferences[r.cashReference] = true;
        TOKEN.safeTransfer(HOLDER_A, HOLDER_A_AMOUNT);
        TOKEN.safeTransfer(HOLDER_B, HOLDER_B_AMOUNT);
        emit Settled(
            r.caseId,
            COUPON_ID,
            r.cashReference,
            digest,
            address(TOKEN),
            HOLDER_A,
            HOLDER_B,
            HOLDER_A_AMOUNT,
            HOLDER_B_AMOUNT
        );
    }
}
