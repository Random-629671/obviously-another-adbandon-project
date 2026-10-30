/**
 * Facade re-export cho GeminiProvider để đảm bảo tương thích ngược 100%
 */
const GeminiProvider = require('./gemini/index.js');

module.exports = GeminiProvider;