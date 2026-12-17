
const express = require("express");
const router = express.Router();

const verifyAdmin = require("../middleware/adminAuth");
const User = require("../models/User");
const Transaction = require("../models/Transaction");
const YearEndingFastTrack = require("../models/YearEndingFastTrack");

const START_DATE = new Date("2026-12-17T00:00:00+05:30");
const END_DATE = new Date("2027-01-06T00:00:00+05:30");

function getDailyAmount(count) {
  if (count >= 100) return 100;
  if (count >= 50) return 50;
  if (count >= 10) return 10;
  if (count >= 5) return 5;
  if (count >= 2) return 2;
  if (count >= 1) return 1;
  return 0;
}

// Admin report
router.get("/progress", verifyAdmin, async (req, res) => {
  try {
    const search = String(req.query.search || "").trim().toLowerCase();

    const directStats = await User.aggregate([
      {
        $match: {
          sponsorId: { $ne: null },
          firstTopUpAt: {
            $gte: START_DATE,
            $lt: END_DATE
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

    const countMap = new Map(
      directStats.map(item => [
        Number(item._id),
        Number(item.directCount || 0)
      ])
    );

    const payments = await YearEndingFastTrack.find({})
      .sort({ dayKey: -1, paidAt: -1 })
      .lean();

    const paymentMap = new Map();

    for (const payment of payments) {
      const id = Number(payment.sponsorId);
      if (!paymentMap.has(id)) paymentMap.set(id, []);
      paymentMap.get(id).push(payment);
    }

    const sponsorIds = [
      ...new Set([
        ...countMap.keys(),
        ...paymentMap.keys()
      ])
    ];

    const users = await User.find({
      userId: { $in: sponsorIds }
    })
      .select("userId name role walletBalance")
      .lean();

    const data = users
      .filter(user => user.role !== "leader")
      .map(user => {
        const directCount = countMap.get(user.userId) || 0;
        const dailyAmount = getDailyAmount(directCount);
        const userPayments = paymentMap.get(user.userId) || [];
        const totalPaid = userPayments.reduce(
          (sum, item) => sum + Number(item.dailyAmount || 0),
          0
        );

        return {
          userId: user.userId,
          name: user.name || "-",
          role: user.role,
          directCount,
          dailyAmount,
          daysPaid: userPayments.length,
          totalPaid,
          remainingDays: Math.max(0, 20 - userPayments.length),
          walletBalance: Number(user.walletBalance || 0),
          payments: userPayments.map(item => ({
            dayKey: item.dayKey,
            directCount: item.directCount,
            amount: item.dailyAmount,
            paidAt: item.paidAt,
            status: item.status
          }))
        };
      })
      .filter(user => {
        if (!search) return true;
        return (
          String(user.userId).includes(search) ||
          user.name.toLowerCase().includes(search)
        );
      })
      .sort((a, b) => b.directCount - a.directCount);

    const summary = {
      participants: data.length,
      totalQualifyingDirects: data.reduce(
        (sum, item) => sum + item.directCount, 0
      ),
      totalPaid: data.reduce(
        (sum, item) => sum + item.totalPaid, 0
      )
    };

    res.json({
      success: true,
      offer: {
        startDate: START_DATE,
        endDate: END_DATE,
        durationDays: 20
      },
      summary,
      data
    });
  } catch (error) {
    console.error("Year Ending Fast Track Admin Report:", error);
    res.status(500).json({
      success: false,
      message: "Unable to load Year Ending Fast Track report."
    });
  }
});

// Complete payment ledger
router.get("/payments", verifyAdmin, async (req, res) => {
  try {
    const payments = await YearEndingFastTrack.find({})
      .sort({ paidAt: -1 })
      .lean();

    const ids = [...new Set(payments.map(p => p.sponsorId))];

    const users = await User.find({ userId: { $in: ids } })
      .select("userId name role")
      .lean();

    const userMap = new Map(
      users.map(user => [user.userId, user])
    );

    res.json({
      success: true,
      data: payments.map(payment => ({
        ...payment,
        user: userMap.get(payment.sponsorId) || null
      }))
    });
  } catch (error) {
    console.error("Year Ending Fast Track Payments:", error);
    res.status(500).json({
      success: false,
      message: "Unable to load payment history."
    });
  }
});

module.exports = router;
