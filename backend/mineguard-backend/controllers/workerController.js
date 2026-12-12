'use strict';
const Worker = require('../models/Worker');
const ApiError = require('../utils/ApiError');
const { paginate } = require('../utils/query');

exports.list = async (req, res) => {
  res.json(await paginate(Worker, {}, { workerId: 1 }, req.query));
};

exports.rename = async (req, res) => {
  const name = req.body?.workerName;
  if (typeof name !== 'string' || !name.trim() || name.length > 100) {
    throw new ApiError(400, 'workerName is required (max 100 characters)');
  }
  const worker = await Worker.findOneAndUpdate(
    { workerId: req.params.workerId }, { workerName: name.trim() }, { returnDocument: 'after' }
  ).lean();
  if (!worker) throw new ApiError(404, 'Worker not found');
  res.json({ success: true, data: worker });
};
