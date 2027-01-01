
const cron = require("node-cron");
const mongoose = require("mongoose");

const User = require("../models/User");
const Transaction = require("../models/Transaction");
const YearEndingFastTrack = require("../models/YearEndingFastTrack");

// const START_DATE = new Date("2026-12-17T00:00:00+05:30");
// const END_DATE = new Date("2027-01-06T00:00:00+05:30");
// const OFFER_DAYS = 20;

const START_DATE = new Date("2026-12-17T00:00:00+05:30");

// Offer payment processing 6 January tak chalega
const END_DATE = new Date("2027-01-06T00:00:00+05:30");

// Direct counting sirf 31 December 2026 tak
const DIRECT_CUTOFF = new Date("2027-01-01T00:00:00+05:30");

const OFFER_DAYS = 20;

let isRunning = false;

function getIndiaDayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

// function getDailyAmount(count) {
//   if (count >= 100) return 100;
//   if (count >= 50) return 50;
//   if (count >= 10) return 10;
//   if (count >= 5) return 5;
//   if (count >= 2) return 2;
//   if (count >= 1) return 1;
//   return 0;
// }

function getDailyAmount(count) {
  const directCount = Math.max(0, Math.floor(Number(count) || 0));
  return directCount;
}

function getOfferDay(dayKey) {
  const [year, month, day] = dayKey.split("-").map(Number);

  const current = Date.UTC(year, month - 1, day);
  const start = Date.UTC(2026, 11, 17);

  return Math.floor((current - start) / 86400000) + 1;
}

function decimalAmount(amount) {
  return mongoose.Types.Decimal128.fromString(
    Number(amount).toFixed(2)
  );
}

// ==========================================
// CREATE OR RECOVER DAILY PAYMENT
// ==========================================
async function createOrGetDailyPayment(
  sponsorId,
  dayKey,
  directCount,
  dailyAmount,
  now
) {
  const transactionId = new mongoose.Types.ObjectId();

  const paymentMarker = {
    dayKey,
    directCount,
    dailyAmount,
    transactionId,
    paidAt: now
  };

  /*
   * Wallet credit and daily marker are saved
   * atomically in the same User document.
   *
   * Same sponsor + same day cannot be credited twice.
   */
  const updatedUser = await User.findOneAndUpdate(
    {
      userId: sponsorId,
      role: { $ne: "leader" },
      "yearEndingFastTrackPayments.dayKey": {
        $ne: dayKey
      }
    },
    [
      {
        $set: {
          walletBalance: {
            $add: [
              { $ifNull: ["$walletBalance", 0] },
              dailyAmount
            ]
          },

          fastTrackIncome: {
            $add: [
              { $ifNull: ["$fastTrackIncome", 0] },
              dailyAmount
            ]
          },

          totalFastTrackIncome: {
            $add: [
              { $ifNull: ["$totalFastTrackIncome", 0] },
              dailyAmount
            ]
          },

          yearEndingFastTrackPayments: {
            $concatArrays: [
              {
                $ifNull: [
                  "$yearEndingFastTrackPayments",
                  []
                ]
              },
              [
                {
                  $mergeObjects: [
                    paymentMarker,
                    {
                      walletBalanceAfter: {
                        $add: [
                          { $ifNull: ["$walletBalance", 0] },
                          dailyAmount
                        ]
                      }
                    }
                  ]
                }
              ]
            ]
          }
        }
      }
    ],
    {
  returnDocument: "after",

      // IMPORTANT: Mongoose update pipeline option
      updatePipeline: true,

      projection: {
        userId: 1,
        role: 1,
        walletBalance: 1,
        yearEndingFastTrackPayments: 1
      }
    }
  ).lean();

  if (updatedUser) {
    const marker = (
      updatedUser.yearEndingFastTrackPayments || []
    ).find(item => item.dayKey === dayKey);

    if (!marker) {
      throw new Error(
        `Payment marker not returned for sponsor ${sponsorId}`
      );
    }

    return {
      marker,
      newlyCredited: true
    };
  }

  // Check whether this payment was already credited.
  const existingUser = await User.findOne({
    userId: sponsorId
  })
    .select("userId role yearEndingFastTrackPayments")
    .lean();

  if (!existingUser) {
    console.warn(
      `[Year Ending Fast Track] Sponsor not found: ${sponsorId}`
    );
    return null;
  }

  const existingMarker = (
    existingUser.yearEndingFastTrackPayments || []
  ).find(item => item.dayKey === dayKey);

  if (!existingMarker) {
    console.log(
      `[Year Ending Fast Track] Skipped sponsor ${sponsorId}. ` +
      `Role: ${existingUser.role}`
    );

    return null;
  }

  return {
    marker: existingMarker,
    newlyCredited: false
  };
}

// ==========================================
// ENSURE TRANSACTION AND PAYMENT HISTORY
// ==========================================
async function ensurePaymentRecords(
  sponsorId,
  marker,
  offerDay
) {
  if (!marker || !marker.transactionId) {
    throw new Error(
      `Payment marker missing for sponsor ${sponsorId}`
    );
  }

  const amount = Number(marker.dailyAmount);
  const walletAfter = Number(marker.walletBalanceAfter);
  const transactionId = marker.transactionId;

  const idempotencyKey =
    `year-ending-fast-track:${sponsorId}:${marker.dayKey}`;

  const transactionData = {
    _id: transactionId,

    userId: sponsorId,
    type: "fast_track",
    source: "year_ending_fast_track",

    amount: decimalAmount(amount),
    grossAmount: decimalAmount(amount),
    fee: decimalAmount(0),
    netAmount: decimalAmount(amount),
    walletBalance: decimalAmount(walletAfter),

    fromUserId: null,
    toUserId: sponsorId,

    description:
      `Year Ending offer Day ${offerDay}: ` +
      `${marker.directCount} qualifying directs`,

    status: "completed",
    date: marker.paidAt,
    idempotencyKey
  };

  /*
   * Recover Transaction if it is missing.
   * Existing transaction with same _id is not overwritten.
   */
  await Transaction.updateOne(
    { _id: transactionId },
    {
      $setOnInsert: transactionData
    },
    { upsert: true }
  );

  /*
   * Recover admin payment history if missing.
   */
  await YearEndingFastTrack.updateOne(
    {
      sponsorId,
      dayKey: marker.dayKey
    },
    {
      $setOnInsert: {
        sponsorId,
        dayKey: marker.dayKey,
        directCount: marker.directCount,
        dailyAmount: amount,
        transactionId,
        status: "paid",
        paidAt: marker.paidAt
      }
    },
    { upsert: true }
  );
}

// ==========================================
// MAIN PROCESS
// ==========================================
async function processYearEndingFastTrack() {
  if (isRunning) {
    console.log(
      "[Year Ending Fast Track] Previous run still active. Skipping."
    );
    return;
  }

  isRunning = true;

  try {
    const now = new Date();
    const dayKey = getIndiaDayKey(now);
    const offerDay = getOfferDay(dayKey);

    if (
      now < START_DATE ||
      now >= END_DATE ||
      offerDay < 1 ||
      offerDay > OFFER_DAYS
    ) {
      console.log(
        "[Year Ending Fast Track] Outside offer dates."
      );
      return;
    }

const directStats = await User.aggregate([
  {
    $match: {
      sponsorId: { $ne: null },
      firstTopUpAt: {
        $gte: START_DATE,
        $lt: DIRECT_CUTOFF,
        $lte: now
      }
    }
  },
  {
    $group: {
      _id: "$sponsorId",
      directCount: { $sum: 1 }
    }
  }
]);

    let processed = 0;
    let recovered = 0;
    let failed = 0;

    for (const item of directStats) {
      const sponsorId = Number(item._id);
      const directCount = Number(item.directCount || 0);
      const dailyAmount = getDailyAmount(directCount);

      if (
        !Number.isSafeInteger(sponsorId) ||
        sponsorId <= 0 ||
        dailyAmount <= 0
      ) {
        continue;
      }

      try {
        const result = await createOrGetDailyPayment(
          sponsorId,
          dayKey,
          directCount,
          dailyAmount,
          now
        );

        if (!result) continue;

        await ensurePaymentRecords(
          sponsorId,
          result.marker,
          offerDay
        );

        if (result.newlyCredited) {
          processed++;

          console.log(
            `[Year Ending Fast Track] PAID | ` +
            `Sponsor: ${sponsorId} | ` +
            `Directs: ${result.marker.directCount} | ` +
            `Amount: $${result.marker.dailyAmount} | ` +
            `Wallet: $${result.marker.walletBalanceAfter}`
          );
        } else {
          recovered++;

          console.log(
            `[Year Ending Fast Track] RECOVERED/VERIFIED | ` +
            `Sponsor: ${sponsorId} | Day: ${dayKey}`
          );
        }
      } catch (paymentError) {
        failed++;

        console.error(
          `[Year Ending Fast Track] Error for sponsor ${sponsorId}:`,
          paymentError
        );
      }
    }

    console.log(
      `[Year Ending Fast Track] Completed ${dayKey} | ` +
      `New payments: ${processed} | ` +
      `Recovered: ${recovered} | ` +
      `Failed: ${failed}`
    );
  } catch (error) {
    console.error(
      "[Year Ending Fast Track] Processing error:",
      error
    );
  } finally {
    isRunning = false;
  }
}

// ==========================================
// START CRON
// ==========================================

function startYearEndingFastTrackCron() {
  // Only PM2 instance 0 runs this cron.
  if (
    process.env.NODE_APP_INSTANCE &&
    process.env.NODE_APP_INSTANCE !== "0"
  ) {
    return;
  }

  // Run ONLY at scheduled time: 11:16 PM India time.
  cron.schedule(
    "49 23 * * *",
    () => {
      processYearEndingFastTrack().catch(error => {
        console.error(
          "[Year Ending Fast Track] Cron error:",
          error
        );
      });
    },
    {
      timezone: "Asia/Kolkata"
    }
  );

  console.log(
    "[Year Ending Fast Track] Scheduled daily at 11:16 PM IST. No startup execution."
  );
}


module.exports = {
  startYearEndingFastTrackCron,
  processYearEndingFastTrack
};
