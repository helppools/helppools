
const mongoose = require("mongoose");

const yearEndingFastTrackSchema = new mongoose.Schema(
  {
    sponsorId: { type: Number, required: true, index: true },
    dayKey: { type: String, required: true },
    directCount: { type: Number, default: 0 },
    dailyAmount: { type: Number, default: 0 },
    transactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Transaction",
      default: null
    },
    status: {
      type: String,
      enum: ["paid", "no_reward"],
      default: "paid"
    },
    paidAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

yearEndingFastTrackSchema.index(
  { sponsorId: 1, dayKey: 1 },
  { unique: true }
);


module.exports = mongoose.model(
  "YearEndingFastTrack",
  yearEndingFastTrackSchema
);
