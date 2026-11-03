/**
 * Lớp lỗi đại diện cho vi phạm hợp đồng dữ liệu runtime (Fail-Fast Contract Violation).
 */
class ContractViolationError extends TypeError {
    /**
     * @param {string} contractName Tên hợp đồng (ví dụ: 'ChatEnvelope', 'TurnRecord')
     * @param {string} field Tên thuộc tính vi phạm
     * @param {string} expected Kiểu hoặc giá trị kỳ vọng
     * @param {any} actual Giá trị thực tế nhận được
     * @param {string} [details] Chi tiết bổ sung
     */
    constructor(contractName, field, expected, actual, details = '') {
        const actualType = actual === null ? 'null' : Array.isArray(actual) ? 'array' : typeof actual;
        const detailSuffix = details ? ` (${details})` : '';
        const message = `[ContractViolationError] Contract "${contractName}" violation at field "${field}": expected ${expected}, got ${actualType}${detailSuffix}`;
        super(message);
        this.name = 'ContractViolationError';
        this.contractName = contractName;
        this.field = field;
        this.expected = expected;
        this.actual = actual;
        if (Error.captureStackTrace) {
            Error.captureStackTrace(this, ContractViolationError);
        }
    }
}

module.exports = {
    ContractViolationError
};