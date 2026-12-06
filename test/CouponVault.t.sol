// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {Test} from "forge-std/Test.sol";
import {CouponVault} from "../src/CouponVault.sol";
import {MockUSD} from "../src/MockUSD.sol";

contract CouponVaultTest is Test {
    CouponVault vault;
    MockUSD cash;
    address governed = address(0xB10C);
    address holderA = address(0x600);
    address holderB = address(0x400);
    uint256 reviewerKey = 12345;
    CouponVault.Resolution resolution;

    function setUp() public {
        cash = new MockUSD();
        vault = new CouponVault(governed, address(cash), vm.addr(reviewerKey), holderA, holderB, keccak256("2026-Q4"));
        cash.mint(address(vault), 2_000e6);
        resolution = CouponVault.Resolution({
            caseId: keccak256("case-001"),
            version: 1,
            cashReference: keccak256("cash-001"),
            couponId: vault.COUPON_ID(),
            token: address(cash),
            amount: 2_000e6,
            registerHash: vault.REGISTER_HASH(),
            evidenceHash: keccak256("approved correction"),
            expiry: block.timestamp + 1 hours
        });
    }

    function signature(CouponVault.Resolution memory r, uint256 key) internal view returns (bytes memory) {
        (uint8 v, bytes32 sigR, bytes32 sigS) = vm.sign(key, vault.resolutionDigest(r));
        return abi.encodePacked(sigR, sigS, v);
    }

    function settle(CouponVault.Resolution memory r, bytes memory sig) internal {
        vm.prank(governed);
        vault.settle(r, sig);
    }

    function testExactPayoutAndConsumedIdentifiers() public {
        settle(resolution, signature(resolution, reviewerKey));
        assertEq(cash.balanceOf(holderA), 1_200e6);
        assertEq(cash.balanceOf(holderB), 800e6);
        assertEq(cash.balanceOf(address(vault)), 0);
        assertTrue(vault.paid());
        assertTrue(vault.usedCases(resolution.caseId));
        assertTrue(vault.usedCashReferences(resolution.cashReference));
    }

    function testDirectCallRejected() public {
        bytes memory sig = signature(resolution, reviewerKey);
        vm.expectRevert(CouponVault.Unauthorized.selector);
        vault.settle(resolution, sig);
    }

    function testWrongReviewerRejected() public {
        bytes memory sig = signature(resolution, 54321);
        vm.expectRevert(CouponVault.InvalidResolution.selector);
        settle(resolution, sig);
    }

    function testExpiredRejected() public {
        bytes memory sig = signature(resolution, reviewerKey);
        vm.warp(resolution.expiry + 1);
        vm.expectRevert(CouponVault.InvalidResolution.selector);
        settle(resolution, sig);
    }

    function testEveryChangedFieldRejected() public {
        bytes memory sig = signature(resolution, reviewerKey);
        for (uint256 i; i < 9; ++i) {
            CouponVault.Resolution memory changed = resolution;
            if (i == 0) changed.caseId = keccak256("other case");
            if (i == 1) changed.version = 2;
            if (i == 2) changed.cashReference = keccak256("other cash");
            if (i == 3) changed.couponId = keccak256("other coupon");
            if (i == 4) changed.token = address(0x123);
            if (i == 5) changed.amount++;
            if (i == 6) changed.registerHash = bytes32(uint256(1));
            if (i == 7) changed.evidenceHash = bytes32(uint256(2));
            if (i == 8) changed.expiry++;
            vm.expectRevert();
            settle(changed, sig);
        }
    }

    function testSignerCannotChangeStoredTerms() public {
        resolution.amount++;
        bytes memory sig = signature(resolution, reviewerKey);
        vm.expectRevert(CouponVault.InvalidResolution.selector);
        settle(resolution, sig);
    }

    function testWrongDomainRejected() public {
        bytes memory sig = signature(resolution, reviewerKey);
        vm.chainId(block.chainid + 1);
        vm.expectRevert(CouponVault.InvalidResolution.selector);
        settle(resolution, sig);
    }

    function testOtherVaultSignatureRejected() public {
        CouponVault other =
            new CouponVault(governed, address(cash), vm.addr(reviewerKey), holderA, holderB, vault.COUPON_ID());
        bytes memory sig = signature(resolution, reviewerKey);
        vm.expectRevert(CouponVault.InvalidResolution.selector);
        vm.prank(governed);
        other.settle(resolution, sig);
    }

    function testInsufficientFundingAtomic() public {
        vm.prank(address(vault));
        assertTrue(cash.transfer(address(0x999), 1));
        bytes memory sig = signature(resolution, reviewerKey);
        vm.expectRevert();
        settle(resolution, sig);
        assertEq(cash.balanceOf(holderA), 0);
        assertEq(cash.balanceOf(holderB), 0);
        assertFalse(vault.paid());
        assertFalse(vault.usedCases(resolution.caseId));
        assertFalse(vault.usedCashReferences(resolution.cashReference));
    }

    function testRepeatRejected() public {
        bytes memory sig = signature(resolution, reviewerKey);
        settle(resolution, sig);
        vm.expectRevert(CouponVault.AlreadySettled.selector);
        settle(resolution, sig);
    }

    function testInvalidInitializationRejected() public {
        address signer = vm.addr(reviewerKey);
        bytes32 coupon = vault.COUPON_ID();
        vm.expectRevert(CouponVault.InvalidResolution.selector);
        new CouponVault(address(0), address(cash), signer, holderA, holderB, coupon);
    }

    function testSettlementTokenUnits() public view {
        assertEq(cash.decimals(), 6);
    }
}
