"use strict";
// Team join codes (data-model spec): 8 characters with no look-alike 0, O, 1 or I.
// 32 characters, so a random byte maps to one without modulo bias.
Object.defineProperty(exports, "__esModule", { value: true });
exports.JOIN_CODE_LENGTH = exports.JOIN_CODE_ALPHABET = void 0;
exports.generateJoinCode = generateJoinCode;
exports.JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
exports.JOIN_CODE_LENGTH = 8;
function generateJoinCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(exports.JOIN_CODE_LENGTH));
    return Array.from(bytes, (byte) => exports.JOIN_CODE_ALPHABET[byte % exports.JOIN_CODE_ALPHABET.length]).join('');
}
