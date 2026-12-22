// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// A plain ERC-20 for the end-to-end test: the whole supply to whoever deploys it, transfers, two transfers in one
/// transaction, as a wallet that batches its calls makes them, and thousands of one in it, as a flood would. Nothing else.
contract Token {
    string public constant name = "Test Token";
    string public constant symbol = "TEST";
    uint8 public constant decimals = 18;
    uint256 public totalSupply = 1_000_000 ether;
    mapping(address => uint256) public balanceOf;

    event Transfer(address indexed from, address indexed to, uint256 value);

    constructor() {
        balanceOf[msg.sender] = totalSupply;
        emit Transfer(address(0), msg.sender, totalSupply);
    }

    function transfer(address to, uint256 value) public returns (bool) {
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        emit Transfer(msg.sender, to, value);
        return true;
    }

    function transferTwice(address to, uint256 one, uint256 two) external {
        transfer(to, one);
        transfer(to, two);
    }

    function transferMany(address to, uint256 value, uint256 times) external {
        for (uint256 i; i < times; i++) transfer(to, value);
    }
}
