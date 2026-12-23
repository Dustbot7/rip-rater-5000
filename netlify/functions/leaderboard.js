const { proxy } = require("./_lib");
exports.handler = (event) => proxy(event, "/api/leaderboard");
