// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice An owner-controlled viewer for versioned HTML contract bytecode.
contract HTMLViewer {
    struct KeyValue {
        string key;
        string value;
    }

    address public immutable owner;
    address public HTML;
    uint256 public version;
    mapping(uint256 => address) public htmlAt;

    event HTMLUpdated(address indexed oldHTML, address indexed newHTML, uint256 indexed version);

    error NotOwner();
    error NoCode();

    constructor(address htmlAddress, address viewerOwner) {
        HTML = htmlAddress;
        owner = viewerOwner;
        version = 1;
        htmlAt[1] = htmlAddress;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// @notice Point this viewer at newly deployed HTML.
    function setHTML(address newHTML) external onlyOwner {
        if (newHTML.code.length == 0) revert NoCode();

        address oldHTML = HTML;
        HTML = newHTML;
        uint256 newVersion = ++version;
        htmlAt[newVersion] = newHTML;

        emit HTMLUpdated(oldHTML, newHTML, newVersion);
    }

    /// @notice Read the complete document from the current HTML contract.
    function html() external view returns (string memory out) {
        return _html(HTML);
    }

    /// @notice Read a prior version without relying on an external registry or indexer.
    function html(uint256 htmlVersion) external view returns (string memory out) {
        return _html(htmlAt[htmlVersion]);
    }

    /// @notice ERC-5219 response for ERC-4804-compatible web3:// gateways.
    function request(string[] memory, KeyValue[] memory)
        external
        view
        returns (uint16 statusCode, string memory body, KeyValue[] memory headers)
    {
        statusCode = 200;
        body = _html(HTML);
        headers = new KeyValue[](2);
        headers[0] = KeyValue("Content-Type", "text/html");
        headers[1] = KeyValue("Cache-Control", "no-cache");
    }

    function resolveMode() external pure returns (bytes32) {
        return "5219";
    }

    function _html(address htmlAddress) private view returns (string memory out) {

        assembly ("memory-safe") {
            let size := extcodesize(htmlAddress)
            out := mload(0x40)
            mstore(out, size)
            extcodecopy(htmlAddress, add(out, 0x20), 0, size)
            mstore(0x40, add(add(out, 0x20), and(add(size, 31), not(31))))
        }
    }
}
/// @notice Deploys HTML contract bytecode and owner-controlled HTML viewers.
contract HTMLFactory {
    uint256 public constant MAX_HTML_BYTES = 24_576;

    event HTMLViewerCreated(address indexed owner, address indexed viewer, address indexed htmlAddress);
    event HTMLCreated(address indexed htmlAddress, bytes32 indexed contentHash);

    error EmptyHTML();
    error HTMLTooLarge(uint256 size);
    error HTMLDeployFailed();

    function deploy(bytes calldata html) external returns (address viewer, address htmlAddress) {
        htmlAddress = _deployHTML(html);
        viewer = address(new HTMLViewer(htmlAddress, msg.sender));

        emit HTMLViewerCreated(msg.sender, viewer, htmlAddress);
    }

    function deployHTML(bytes calldata html) external returns (address htmlAddress) {
        htmlAddress = _deployHTML(html);
    }

    function _deployHTML(bytes calldata html) internal returns (address htmlAddress) {
        uint256 length = html.length;
        if (length == 0) revert EmptyHTML();
        if (length > MAX_HTML_BYTES) revert HTMLTooLarge(length);

        // PUSH2 length, DUP1, PUSH1 0x0a, PUSH0, CODECOPY, PUSH0, RETURN, then HTML.
        // The resulting contract's runtime bytecode is exactly the supplied HTML bytes.
        bytes memory initCode = abi.encodePacked(
            hex"61",
            bytes2(uint16(length)),
            hex"80600a5f395ff3",
            html
        );

        assembly ("memory-safe") {
            htmlAddress := create(0, add(initCode, 0x20), mload(initCode))
        }

        if (htmlAddress == address(0)) revert HTMLDeployFailed();
        emit HTMLCreated(htmlAddress, keccak256(html));
    }
}
