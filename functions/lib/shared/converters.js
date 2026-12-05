"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.memberConverter = exports.submissionConverter = exports.taskConverter = exports.teamConverter = void 0;
function isTimestamp(value) {
    return typeof value === 'object' && value !== null && typeof value.toDate === 'function';
}
function isPlainObject(value) {
    return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}
function readValue(value) {
    if (isTimestamp(value))
        return value.toDate();
    if (Array.isArray(value))
        return value.map(readValue);
    if (isPlainObject(value)) {
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, readValue(inner)]));
    }
    return value;
}
// Firestore rejects undefined, so optional fields that are unset are left out.
function writeValue(value) {
    if (Array.isArray(value))
        return value.map(writeValue);
    if (isPlainObject(value)) {
        return Object.fromEntries(Object.entries(value)
            .filter(([, inner]) => inner !== undefined)
            .map(([key, inner]) => [key, writeValue(inner)]));
    }
    return value;
}
function createConverter(defaults = () => ({})) {
    return {
        toFirestore(model) {
            const { id: _id, ...data } = model;
            return writeValue(data);
        },
        fromFirestore(id, data) {
            return { ...defaults(), ...readValue(data), id };
        },
    };
}
exports.teamConverter = createConverter(() => ({ score: 0, completedTaskIds: [], memberCount: 0 }));
exports.taskConverter = createConverter();
exports.submissionConverter = createConverter();
exports.memberConverter = createConverter();
