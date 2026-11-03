const { ContractViolationError } = require('./contractError');
const envelopeContract = require('./envelopeContract');
const turnContract = require('./turnContract');
const ipcPayloadContract = require('./ipcPayloadContract');
const providerContract = require('./providerContract');
const configContract = require('./configContract');

module.exports = {
    ContractViolationError,
    ...envelopeContract,
    ...turnContract,
    ...ipcPayloadContract,
    ...providerContract,
    ...configContract
};