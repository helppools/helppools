const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer'); // 🔥 Naya OTP ke liye

// Models
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Setting = require('../models/Setting');
const TopUp = require('../models/TopUp'); 
const DummyTransaction = require('../models/DummyTransaction');
const DummyUser = require('../models/DummyUser.js'); 
const FastTrack = require('../models/FastTrack');
const FakeUser = require('../models/FakeUser');

// Middleware & Utils
const authMiddleware = require('../middleware/authMiddleware');
const checkFeature = require("../middleware/checkFeatureEnabled");
const { bot } = require('../utils/telegramBot');

// ==========================================
// 🔥 SMTP Transporter Setup (OTP ke liye)
// ==========================================
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'mail.privateemail.com',
    port: process.env.SMTP_PORT || 587,
    secure: false, 
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

// 👇 ISKE NICHE AAPKE SAARE ROUTES (API) AAYENGE 👇
// Controllers
// Controllers ko import kiya
const {
  getUserById,
  getSponsorName // 👈 Ye add kiya hai naye logic ke liye
} = require('../controllers/userController');

// ==========================================
// 🚀 ROUTES DEFINITION
// ==========================================


// =========================================================================
// 🔥 NEW SMART CAPPING ENGINE FOR REAL TOPUPS (SYNCED WITH CRON)
// =========================================================================
const processGlobalTeamGrowth = async (excludeUserId) => {
    const todayStr = new Date().toISOString().split('T')[0];

    // Sirf Active Users ko uthayenge aur jisne ID lagayi hai (excludeUserId) usko chhod denge
    const activeUsers = await User.find({ isToppedUp: true, userId: { $ne: excludeUserId } })
        .select('_id globalTeamCount directCount todayGlobalTeamAdded lastGlobalTeamAddDate');

    const bulkOps = [];

    for (const user of activeUsers) {
        const team = user.globalTeamCount || 0;
        const directs = user.directCount || 0;

        // Daily limit reset check (Sirf Admin panel me dikhane ke liye chahiye)
        let todayAdded = user.todayGlobalTeamAdded || 0;
        if (user.lastGlobalTeamAddDate !== todayStr) {
            todayAdded = 0;
        }

        // --- STEP 1: STRICT MILESTONE LOCKS (Level 6 Tak Free Growth) ---
        let isLocked = false;
        
        // 🔥 Level 5 (760) ka lock hata diya. Ab seedha Level 6 (2360) par lock lagega
        if (team === 2360 && directs < 6) isLocked = true;       // Level 6 to 7
        else if (team === 4360 && directs < 8) isLocked = true;  // Level 7 to 8
        else if (team === 7360 && directs < 10) isLocked = true; // Level 8 to 9
        else if (team === 11360 && directs < 12) isLocked = true; // Level 9 to 10
        else if (team === 16360 && directs < 14) isLocked = true; // Level 10 to 11
        else if (team === 23860 && directs < 16) isLocked = true; // Level 11 to 12
        else if (team === 33860 && directs < 18) isLocked = true; // Full Plan Complete

        if (isLocked) continue; // Agar exact milestone par direct kam hain, toh yahin Jam/Freeze kardo.

        // --- STEP 2: DAILY CAPPING LOGIC (REMOVED COMPLETELY) ---
        // Ab koi daily limit nahi hai, natural badhega.

        // --- STEP 3: BULK UPDATE PREPARATION ---
        if (user.lastGlobalTeamAddDate !== todayStr) {
            // 🔄 NAYA DIN AAYA HAI: Aaj ka count DB me 1 se restart karo
            bulkOps.push({
                updateOne: {
                    filter: { _id: user._id },
                    update: {
                        $inc: { globalTeamCount: 1 },
                        $set: { todayGlobalTeamAdded: 1, lastGlobalTeamAddDate: todayStr }
                    }
                }
            });
        } else {
            // ⏩ SAME DIN HAI: Normal increment karte raho
            bulkOps.push({
                updateOne: {
                    filter: { _id: user._id },
                    update: {
                        $inc: { globalTeamCount: 1, todayGlobalTeamAdded: 1 },
                        $set: { lastGlobalTeamAddDate: todayStr }
                    }
                }
            });
        }
    }

    // Ek sath sabhi users ko DB mein update karo
    if (bulkOps.length > 0) {
        await User.bulkWrite(bulkOps);
    }
};





 

// 👤 Get Sponsor Name (Register page par verification ke liye)
router.get('/sponsor/:id', getSponsorName);

 

 
// // 🔍 Get User By ID (Dashboard data, real + fake count yahan se jayega)
// // ⚠️ ISE SABSE NEECHE HI RAKHNA HAI
// router.get('/:userId', authMiddleware, getUserById); // Ye to sabse pehle hona chahiye
// 
// // ---------------------------
// Helper: Check if target is in downline
const isUserInDownline = async (rootUserId, targetUserId) => {
  const visited = new Set();
  const queue = [rootUserId];

  while (queue.length > 0) {
    const current = queue.shift();
    if (visited.has(current)) continue;
    visited.add(current);

    const downlines = await User.find({ sponsorId: current }).select('userId');
    for (const user of downlines) {
      if (user.userId === targetUserId) return true;
      queue.push(user.userId);
    }
  }

  return false;
};

// ---------------------------
// Referral Tree
// router.get('/tree/:userId', async (req, res) => {
  router.get('/tree/:userId', authMiddleware, async (req, res) => {
    if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: 'Access denied' });
}
  try {
    const userId = Number(req.params.userId);
    const user = await User.findOne({ userId });
    if (!user) return res.status(404).json({ message: 'User not found' });

    const referrals = await User.find({ sponsorId: userId });

    const tree = {
      userId: user.userId,
      name: user.name,
      children: referrals.map(r => ({ userId: r.userId, name: r.name, children: [] }))
    };

    res.json(tree);
  } catch (err) {
    console.error('Error generating tree:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

/// Helper Function: Pure Team Count nikalne ke liye (Recursive)
// Isko route ke bahar ya andar define kar sakte hain
const getDownlineCount = async (sponsorId) => {
  const referrals = await User.find({ sponsorId: Number(sponsorId) });
  let count = referrals.length;
  for (const r of referrals) {
    count += await getDownlineCount(r.userId);
  }
  return count;
};







// Apni backend user routes wali file mein (e.g., routes/user.js)
const SystemSettings = require('../models/SystemSettings'); // Path check kar lena

// routes/user.js

// 1. Static route ko upar rakhein (Isko pehle check karega)
router.get('/system-settings', async (req, res) => {
    try {
        const SystemSettings = require('../models/SystemSettings');
        let settings = await SystemSettings.findOne();
        if (!settings) {
            settings = await SystemSettings.create({
                depositEnabled: true, topupEnabled: true, 
                transferEnabled: true, withdrawEnabled: true, toWalletEnabled: true
            });
        }
        res.json(settings);
    } catch (error) {
        res.status(500).json({ message: "Error fetching settings" });
    }
});

 











// =========================================================
// 🔥 SECURE PROFILE UPDATE & WALLET ROUTES
// =========================================================

// 1. Send OTP to Email (SECURED)
// Ab authMiddleware laga diya hai, aur req.body.userId nahi balki token se userId nikal rahe hain.
// router.post('/send-edit-otp', authMiddleware, async (req, res) => {
//     try {
//         const user = await User.findOne({ userId: req.user.userId }); // 🔥 ALWAYS use req.user.userId
//         if (!user) return res.status(404).json({ message: "User not found" });

//         // Generate 6 digit OTP
//         const otp = Math.floor(100000 + Math.random() * 900000).toString();
//         user.editProfileOtp = otp;
//         user.editProfileOtpExpiry = Date.now() + 10 * 60 * 1000; // 10 minutes expiry
//         await user.save();

//         const mailOptions = {
//             from: `"${process.env.APP_NAME}" <${process.env.EMAIL_USER}>`,
//             to: user.email,
//             subject: 'OTP for Profile Update',
//             html: `<h3>Your Profile Edit OTP</h3>
//                    <p>Your OTP to unlock profile editing is: <b style="font-size:20px; color:green;">${otp}</b></p>
//                    <p>This OTP is valid for 10 minutes. Do not share it with anyone.</p>`
//         };

//         // Note: Assumes transporter is defined elsewhere in your file
//         await transporter.sendMail(mailOptions);
//         res.json({ success: true, message: "OTP sent to your registered email." });
//     } catch (error) {
//         console.error("OTP Error:", error);
//         res.status(500).json({ success: false, message: "Failed to send OTP." });
//     }
// });

router.post('/send-edit-otp', authMiddleware, async (req, res) => {
    try {
        const user = await User.findOne({ userId: req.user.userId }); // 🔥 ALWAYS use req.user.userId
        if (!user) return res.status(404).json({ message: "User not found" });

        // 🕒 RATE LIMITING LOGIC: Din mein sirf 3 OTP
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()); // Aaj raat 12:00 AM ka time

        // Agar last OTP request aaj se pehle ki hai (kal ki ya purani), toh count 0 kardo (Reset)
        if (!user.lastOtpRequestDate || user.lastOtpRequestDate < startOfToday) {
            user.otpRequestCount = 0; 
        }

        // Limit Check: Agar count 3 ya usse zyada hai, toh error de do
        if (user.otpRequestCount >= 3) {
            return res.status(429).json({ 
                success: false, 
                message: "Daily limit exceeded. You can only request OTP 3 times a day." 
            });
        }

        // 🔐 Generate 6 digit OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        user.editProfileOtp = otp;
        user.editProfileOtpExpiry = Date.now() + 10 * 60 * 1000; // 10 minutes expiry

        // Update limit count aur date
        user.otpRequestCount += 1; 
        user.lastOtpRequestDate = now;

        await user.save();

        // 📧 SEND REAL EMAIL (Ab bypass hٹا diya gaya hai)
        const mailOptions = {
            from: `"${process.env.APP_NAME}" <${process.env.EMAIL_USER}>`,
            to: user.email,
            subject: 'OTP for Profile Update',
            html: `<h3>Your Profile Edit OTP</h3>
                   <p>Your OTP to unlock profile editing is: <b style="font-size:20px; color:green;">${otp}</b></p>
                   <p>This OTP is valid for 10 minutes. Do not share it with anyone.</p>`
        };

        // Note: Assumes transporter is defined elsewhere in your file
        await transporter.sendMail(mailOptions);
        
        // Success response (Clean)
        res.json({ success: true, message: "OTP sent to your registered email." });
        
    } catch (error) {
        console.error("OTP Error:", error);
        res.status(500).json({ success: false, message: "Failed to send OTP." });
    }
});

// 2. Verify OTP (SECURED)
// Isme bhi authMiddleware add kiya gaya hai
router.post('/verify-edit-otp', authMiddleware, async (req, res) => {
    try {
        const { otp } = req.body; // userId body se nahi lena!
        const user = await User.findOne({ userId: req.user.userId }); // 🔥 Secure check

        if (!user) {
            return res.status(400).json({ success: false, message: "User not found." });
        }

        if (!user.editProfileOtp || user.editProfileOtpExpiry < Date.now()) {
            return res.status(400).json({ success: false, message: "OTP has expired or was not requested." });
        }

        if (String(user.editProfileOtp) !== String(otp)) {
            return res.status(400).json({ success: false, message: "Invalid OTP." });
        }

        // OTP Sahi hai! Clear OTP and give 15 mins access window
        user.editProfileOtp = undefined;
        user.editProfileOtpExpiry = undefined;
        user.profileEditAccessExpiry = Date.now() + 15 * 60 * 1000; // 15 mins window to edit
        await user.save();

        res.json({ success: true, message: "OTP Verified. Profile unlocked for 15 minutes." });
    } catch (error) {
        console.error("OTP Verify Error:", error);
        res.status(500).json({ success: false, message: "Verification failed." });
    }
});

// 3. Update Profile & Wallet (SECURED)
// Bina auth token ke ab update nahi hoga
router.put('/update-profile-secure', authMiddleware, async (req, res) => {
    try {
        const { name, mobile, email, newWalletAddress } = req.body; // userId removed from here
        const user = await User.findOne({ userId: req.user.userId }); // 🔥 Secure

        if (!user) {
            return res.status(404).json({ success: false, message: "User not found." });
        }

        // Check if user has verified OTP recently (within 15 mins)
        if (!user.profileEditAccessExpiry || user.profileEditAccessExpiry < Date.now()) {
            // Security measure: agar try kiya aur fail hua, access deny.
            return res.status(403).json({ success: false, message: "Session expired or unauthorized. Please verify OTP first." });
        }

        // 🔥 Email Change Logic
        if (email && email.trim() !== '' && email !== user.email) {
            const emailExists = await User.findOne({ email: email.trim() });
            if (emailExists) {
                return res.status(400).json({ success: false, message: "This email is already used by another account." });
            }
            user.email = email.trim(); 
        }

        // Basic Profile Update
        user.name = name || user.name;
        user.mobile = mobile || user.mobile;

        // 🔥 Safe checks ke saath Wallet Logic
        const currentWallet = user.walletAddress || ""; 
        const newWallet = newWalletAddress ? newWalletAddress.trim() : "";

        if (newWallet !== "" && newWallet !== currentWallet) {
            const currentCount = user.walletAddressChangeCount || 0;
            if (currentCount >= 3) {
                return res.status(400).json({ success: false, message: "Wallet address change limit (3 times) exceeded." });
            }

           if (currentWallet !== '') {
                if (!user.walletAddressHistory) {
                    user.walletAddressHistory = [];
                }
                user.walletAddressHistory.push({ 
                    address: currentWallet, 
                    changedAt: new Date(),
                    updatedBy: "User" // 🔥 NAYI LINE
                });
            }

            user.walletAddress = newWallet;
            user.walletAddressChangeCount = currentCount + 1; 
            
            if (user.walletAddressChangeCount === 1) {
                user.walletAddressChangeWindowStart = new Date();
            }
        }

        // 🔒 SEVERE SECURITY: Lock profile instantly after ONE successful update to prevent multi-updates
        user.profileEditAccessExpiry = undefined;
        
        await user.save();

res.json({
  success: true,
  message: "Profile updated successfully!",
  user: {
    userId: user.userId,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    walletAddress: user.walletAddress,
    walletAddressChangeCount: user.walletAddressChangeCount
  }
});    } catch (error) {
        console.error("Profile Update Error:", error);
        res.status(500).json({ success: false, message: "Profile update failed. Check backend console." });
    }
});
  // ---------------------------
// 1. UPDATED: Direct Team Route
// ---------------------------
// ---------------------------
// 1. UPDATED (SUPER FAST): Direct Team Route
// ---------------------------
 
// router.get('/direct-team/:userId', async (req, res) => {
  router.get('/direct-team/:userId', authMiddleware, async (req, res) => {
    if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: 'Access denied' });
}
  try {
    const currentUserId = Number(req.params.userId);

    if (!Number.isSafeInteger(currentUserId) || currentUserId <= 0) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    // Load users once
    const allUsers = await User.find(
      {},
      'userId sponsorId name mobile country topUpAmount createdAt role'
    ).lean();

    const currentUserData = allUsers.find(
      u => Number(u.userId) === currentUserId
    );

    if (!currentUserData) {
      return res.status(404).json({ message: "User not found" });
    }

    const isSuperLeader = currentUserData.role === 'superleader';

    // Build network maps
    const directMap = new Map();

    for (const u of allUsers) {
      const sponsorId = Number(u.sponsorId);

      if (u.sponsorId != null && Number.isSafeInteger(sponsorId)) {
        if (!directMap.has(sponsorId)) {
          directMap.set(sponsorId, []);
        }

        directMap.get(sponsorId).push(u);
      }
    }

    // Main user's total team (existing breakaway rule preserved)
    let mainUserTotalTeam = 0;
    const mainQueue = [...(directMap.get(currentUserId) || [])];
    let mainIndex = 0;

    while (mainIndex < mainQueue.length) {
      const currentNode = mainQueue[mainIndex++];
      mainUserTotalTeam++;

      // Preserve existing leader breakaway for normal users.
      if (currentNode.role === 'leader' && !isSuperLeader) {
        continue;
      }

      const children = directMap.get(Number(currentNode.userId)) || [];

      for (const child of children) {
        mainQueue.push(child);
      }
    }

    // Direct members and their team statistics
    const myDirects = directMap.get(currentUserId) || [];

    const teamWithStats = myDirects.map((direct, index) => {
      const membersDirects =
        directMap.get(Number(direct.userId)) || [];

      const directCount = membersDirects.length;

      // IMPORTANT:
      // Do not hide a direct Leader's own team statistics.
      // Count the Leader's team using the existing nested
      // breakaway rule for leaders below them.
      let teamSize = 0;
      const subQueue = [...membersDirects];
      let subIndex = 0;

      while (subIndex < subQueue.length) {
        const subNode = subQueue[subIndex++];
        teamSize++;

        // Preserve nested leader breakaway for normal users.
        if (subNode.role === 'leader' && !isSuperLeader) {
          continue;
        }

        const subChildren =
          directMap.get(Number(subNode.userId)) || [];

        for (const child of subChildren) {
          subQueue.push(child);
        }
      }

      return {
        srNo: index + 1,
        userId: direct.userId,
        name: direct.name,
        mobile: direct.mobile,
        country: direct.country,
        role: direct.role,
        topUpAmount: direct.topUpAmount,
        createdAt: direct.createdAt,

        // Leader's own counts are now visible.
        totalDirects: directCount,
        totalTeam: teamSize,
        globalTeamCount: teamSize,
        directCount: directCount
      };
    });

    // Newest directs first
    teamWithStats.sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    return res.json({
      team: teamWithStats,
      totalTeam: mainUserTotalTeam
    });

  } catch (err) {
    console.error("Error in direct-team API:", err);

    return res.status(500).json({
      message: "Server error"
    });
  }
});



router.get('/all-team/:userId', authMiddleware, async (req, res) => {
  try {
    // 1. Security: User sirf apni team dekh sakta hai
    const currentUserId = Number(req.params.userId);

    if (
      !Number.isSafeInteger(currentUserId) ||
      currentUserId !== Number(req.user.userId)
    ) {
      return res.status(403).json({
        message: 'Access denied'
      });
    }

    // 2. Saare required users load karo
    const allUsers = await User.find(
      {},
      '_id userId sponsorId name country topUpAmount createdAt role'
    ).lean();

    // 3. Sponsor map: String conversion se type mismatch solve
    const directMap = new Map();

    for (const user of allUsers) {
      if (
        user.sponsorId !== null &&
        user.sponsorId !== undefined &&
        user.sponsorId !== ''
      ) {
        const sponsorKey = String(user.sponsorId).trim();

        if (!directMap.has(sponsorKey)) {
          directMap.set(sponsorKey, []);
        }

        directMap.get(sponsorKey).push(user);
      }
    }

    // 4. Complete team traversal
    const allTeam = [];
    const queue = [];
    const visited = new Set();

    let directCount = 0;
    const levelWiseCount = {};

    const directs =
      directMap.get(String(currentUserId)) || [];

    for (const direct of directs) {
      queue.push({
        user: direct,
        level: 1
      });
    }

    let queueIndex = 0;

    while (queueIndex < queue.length) {
      const { user, level } = queue[queueIndex++];

      const userKey = String(user.userId);

      // Duplicate ya circular referral se protection
      if (visited.has(userKey)) {
        continue;
      }

      visited.add(userKey);

      // 5. Team statistics
      if (level === 1) {
        directCount++;
      }

      levelWiseCount[level] =
        (levelWiseCount[level] || 0) + 1;

      // 6. Member response
      allTeam.push({
        srNo: allTeam.length + 1,
        _id: user._id,
        userId: user.userId,
        name: user.name,
        country: user.country,
        topUpAmount: user.topUpAmount || 0,
        createdAt: user.createdAt,
        level: level
      });

      // 7. IMPORTANT: No leader breakaway.
      // Har member ke neeche ke saare members traverse honge.
      const children =
        directMap.get(userKey) || [];

      for (const child of children) {
        queue.push({
          user: child,
          level: level + 1
        });
      }
    }

    // 8. Same response structure
    return res.json({
      team: allTeam,
      totalTeamCount: allTeam.length,
      directCount: directCount,
      indirectCount: allTeam.length - directCount,
      levelWiseCount: levelWiseCount
    });

  } catch (err) {
    console.error('Error fetching complete team:', err);

    return res.status(500).json({
      message: 'Server error'
    });
  }
});


// ---------------------------
// 2. All Team (No Change Needed, but kept for reference)
// ---------------------------
// ---------------------------
// 2. All Team (HIGHLY OPTIMIZED WITH GRAPH LOOKUP)
// ---------------------------
 

// ---------------------------
// 2. All Team (No Change Needed, but kept for reference)
// ---------------------------
// ---------------------------
// 2. All Team (HIGHLY OPTIMIZED WITH GRAPH LOOKUP)
// ---------------------------
// router.get('/all-team/:userId', async (req, res) => {
//   try {
//     const currentUserId = Number(req.params.userId);

//     // 🔥 1. Ek hi baar me saare users RAM mein load karenge (Superfast + Role Checking)
//     const allUsers = await User.find({}, '_id userId sponsorId name country topUpAmount createdAt role').lean();

//     // 2. RAM mein Network Tree banayenge
//     const directMap = new Map();
//     for (let u of allUsers) {
//         if (u.sponsorId) {
//             if (!directMap.has(u.sponsorId)) {
//                 directMap.set(u.sponsorId, []);
//             }
//             directMap.get(u.sponsorId).push(u);
//         }
//     }

//     // 3. Traversal with SECRET BREAKAWAY
//     let allTeam = [];
//     let queue = [];
    
//     // Stats maintain karne ke variables (Aapke purane code ke hisaab se)
//     let directCount = 0;
//     const levelWiseCount = {};

//     // Pehle apne direct (Level 1) walo ko queue mein daalo
//     const directs = directMap.get(currentUserId) || [];
//     for (let d of directs) {
//         queue.push({ user: d, level: 1 });
//     }

//     // Ab poora network traverse karenge
//     while (queue.length > 0) {
//         const { user, level } = queue.shift();

//         // Stats update karo
//         if (level === 1) directCount++;
//         levelWiseCount[level] = (levelWiseCount[level] || 0) + 1;

//         // User ko All Team list mein add kar do
//         allTeam.push({
//             srNo: allTeam.length + 1,
//             _id: user._id,
//             userId: user.userId,
//             name: user.name,
//             country: user.country,
//             topUpAmount: user.topUpAmount || 0,
//             createdAt: user.createdAt,
//             level: level
//             // Role ko hum response mein bhej hi nahi rahe, taaki frontend par kisi ko doubt na ho!
//         });

//         // 🛑 SECRET BREAKAWAY WALL 🛑
//         // Agar ye current banda 'leader' hai, toh network aage badhna band ho jayega.
//         // Iska matlab uske neeche ke Level 2, Level 3 wale log check hi nahi honge!
//         if (user.role === 'leader') {
//             continue; 
//         }

//         // Agar leader nahi hai, toh uske direct logo ko queue mein dalo (Next Level ke liye)
//         const children = directMap.get(user.userId) || [];
//         for (let child of children) {
//             queue.push({ user: child, level: level + 1 });
//         }
//     }

//     // 4. Response exactly aapke purane format me bhej rahe hain
//     res.json({
//       team: allTeam,
//       totalTeamCount: allTeam.length,
//       directCount: directCount,
//       indirectCount: allTeam.length - directCount,
//       levelWiseCount: levelWiseCount
//     });

//   } catch (err) {
//     console.error('Error fetching team:', err);
//     res.status(500).json({ message: 'Server error' });
//   }
// });

// router.get('/all-team/:userId', authMiddleware, async (req, res) => {
//     try {
//       if (Number(req.params.userId) !== Number(req.user.userId)) {
//   return res.status(403).json({ message: 'Access denied' });
// }
//     const currentUserId = Number(req.params.userId);

//     // 🔥 1. Ek hi baar me saare users RAM mein load karenge (Superfast + Role Checking)
//     const allUsers = await User.find({}, '_id userId sponsorId name country topUpAmount createdAt role').lean();

//     // 🔥 CURRENT USER KA ROLE CHECK KARO (Check if he is a Super Leader)
//     const currentUserData = allUsers.find(u => u.userId === currentUserId);
//     const isSuperLeader = currentUserData && currentUserData.role === 'superleader';

//     // 2. RAM mein Network Tree banayenge
//     const directMap = new Map();
//     for (let u of allUsers) {
//         if (u.sponsorId) {
//             if (!directMap.has(u.sponsorId)) {
//                 directMap.set(u.sponsorId, []);
//             }
//             directMap.get(u.sponsorId).push(u);
//         }
//     }

//     // 3. Traversal with SECRET BREAKAWAY
//     let allTeam = [];
//     let queue = [];
    
//     // Stats maintain karne ke variables (Aapke purane code ke hisaab se)
//     let directCount = 0;
//     const levelWiseCount = {};

//     // Pehle apne direct (Level 1) walo ko queue mein daalo
//     const directs = directMap.get(currentUserId) || [];
//     for (let d of directs) {
//         queue.push({ user: d, level: 1 });
//     }

//     // Ab poora network traverse karenge
//     while (queue.length > 0) {
//         const { user, level } = queue.shift();

//         // Stats update karo
//         if (level === 1) directCount++;
//         levelWiseCount[level] = (levelWiseCount[level] || 0) + 1;

//         // User ko All Team list mein add kar do
//         allTeam.push({
//             srNo: allTeam.length + 1,
//             _id: user._id,
//             userId: user.userId,
//             name: user.name,
//             country: user.country,
//             topUpAmount: user.topUpAmount || 0,
//             createdAt: user.createdAt,
//             level: level
//             // Role ko hum response mein bhej hi nahi rahe, taaki frontend par kisi ko doubt na ho!
//         });

//         // 🛑 SECRET BREAKAWAY WALL (WITH SUPER LEADER BYPASS) 🛑
//         // Agar ye current banda 'leader' hai, aur jo dekh raha hai wo 'superleader' NAHI hai, toh aage mat badho.
//         if (user.role === 'leader' && !isSuperLeader) {
//             continue; 
//         }

//         // Agar leader nahi hai (ya phir dekhne wala superleader hai), toh uske direct logo ko queue mein dalo
//         const children = directMap.get(user.userId) || [];
//         for (let child of children) {
//             queue.push({ user: child, level: level + 1 });
//         }
//     }

//     // 4. Response exactly aapke purane format me bhej rahe hain
//     res.json({
//       team: allTeam,
//       totalTeamCount: allTeam.length,
//       directCount: directCount,
//       indirectCount: allTeam.length - directCount,
//       levelWiseCount: levelWiseCount
//     });

//   } catch (err) {
//     console.error('Error fetching team:', err);
//     res.status(500).json({ message: 'Server error' });
//   }
// });




// ---------------------------
// Wallet History
// router.get('/wallet-history/:userId', async (req, res) => {
 
 
 
 
  router.get('/wallet-history/:userId', authMiddleware, async (req, res) => {
  try {
    if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: 'Access denied' });
}
    const txs = await Transaction.find({
      userId: Number(req.params.userId),
      type: { $in: ['topup', 'deposit', 'transfer'] }
    }).sort({ date: -1 });

    res.json({ history: txs });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

 // Block/Unblock Users
 
// ---------------------------
// All Users

// ---------------------------
  // ---------------------------
// All Users
 
// GET USER POOL STATUS
// GET USER POOL STATUS (Formatted for Frontend)
// GET USER POOL STATUS
// router.get('/pool-status/:userId', async (req, res) => {
  router.get('/pool-status/:userId', authMiddleware, async (req, res) => {
  try {
    if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: 'Access denied' });
}
    const user = await User.findOne({ userId: req.params.userId }).select('activePools').lean();
    if (!user) return res.status(404).json({ message: "User not found" });
    
    // 🔥 Sirf wahi pools dikhayenge jo sach me ACTIVE hain aur jinka paisa milna chalu ho gaya hai
    const formattedPools = (user.activePools || [])
      .filter(pool => pool.status === 'ACTIVE' || Number(pool.daysPaid) > 0) 
      .map((pool, index) => {
        return {
          level: pool.level || (index + 1),
          status: (pool.status || 'ACTIVE').toUpperCase(),
          daysPaid: Number(pool.daysPaid) || 0,
          totalDays: Number(pool.totalDays) || 100,
          dailyAmount: Number(pool.dailyAmount) || 0
        };
      });

    res.json({ success: true, activePools: formattedPools });
  } catch (error) {
    console.error("Pool Status Error:", error);
    res.status(500).json({ message: "Server Error" });
  }
});

// ✅ PROMO USER DEDICATED ROUTE
 




// C:\Users\HP\Desktop\Cryptocommunity\backend\routes\user.js (Ya jahan aapki user APIs hain)
// C:\Users\HP\Desktop\Cryptocommunity\backend\routes\user.js

 
 
// 🔥 Target 8 hata diya, sirf Target 7 tak rakha hai
const REWARD_MILESTONES = [
  { target: 50, strongLeg: 25, otherLegs: 25, reward: 30, title: "Target 1" },
  { target: 250, strongLeg: 125, otherLegs: 125, reward: 100, title: "Target 2" },
  { target: 750, strongLeg: 375, otherLegs: 375, reward: 200, title: "Target 3" },
  { target: 1750, strongLeg: 875, otherLegs: 875, reward: 300, title: "Target 4" },
  { target: 3750, strongLeg: 1875, otherLegs: 1875, reward: 500, title: "Target 5" },
  { target: 6750, strongLeg: 3375, otherLegs: 3375, reward: 1000, title: "Target 6" },
  { target: 11750, strongLeg: 5875, otherLegs: 5875, reward: 1500, title: "Target 7" }
];

// 🔥 SPEED FIX: Simple In-Memory Cache
const rewardCache = new Map();
const CACHE_TTL = 15 * 60 * 1000; 

router.get('/monthly-reward-stats/:userId', authMiddleware, async (req, res) => {
      try {
        if (Number(req.params.userId) !== Number(req.user.userId)) {
    return res.status(403).json({ message: 'Access denied' });
}
        const userId = Number(req.params.userId); 
        
        // 🚀 CACHE CHECK
        if (rewardCache.has(userId)) {
            const cached = rewardCache.get(userId);
            if (Date.now() - cached.timestamp < CACHE_TTL) {
                return res.json(cached.data);
            } else {
                rewardCache.delete(userId); 
            }
        }

        // 👑 🔥 FIX 1: Current User ka role check karo
        const currentUser = await User.findOne({ userId: userId }).select('role').lean();
        const isSuperLeader = currentUser && currentUser.role === 'superleader';

        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

        // 👑 🔥 FIX 2: isSuperLeader flag ko function me bhejo!
        const legStats = await getMonthlyLegStats(userId, startOfMonth, endOfMonth, isSuperLeader);
        
        // Find current and next target
        let achievedTargets = [];
        let nextTarget = REWARD_MILESTONES[0];

        for (let milestone of REWARD_MILESTONES) {
            if (legStats.strongLeg >= milestone.strongLeg && legStats.otherLegs >= milestone.otherLegs) {
                achievedTargets.push(milestone);
            } else {
                nextTarget = milestone;
                break;
            }
        }

        // Response Data
        const responseData = {
            success: true,
            strongLeg: legStats.strongLeg,
            otherLegs: legStats.otherLegs,
            strongLegId: legStats.strongLegId,     
            strongLegName: legStats.strongLegName, 
            milestones: REWARD_MILESTONES,
            nextTarget: nextTarget
        };

        // 🚀 CACHE SAVE
        rewardCache.set(userId, {
            data: responseData,
            timestamp: Date.now()
        });

        res.json(responseData);

    } catch (error) {
        console.error("Reward Stats Error:", error);
        res.status(500).json({ success: false, message: "Failed to fetch reward stats." });
    }
});
   
// =======================================================
// 🔥 NEW $30 GLOBAL AUTO-POOL TOP-UP ROUTE 🔥
// =======================================================



  
 // =======================================================
// NORMAL TOP-UP ROUTE
// Full deduction from walletBalance only
// =======================================================

 
const PackageSubscription = require("../models/PackageSubscription");

// ============================================================
// COMMON COMMISSION HELPER — BOTH ROUTES USE THIS
// Direct Level 1 = 25%
// Level 2–10 = 1%
// Level 11–20 = 0.5%
// ============================================================

 


async function distributePackageCommission(
  targetUser,
  packageAmount,
  subscriptionId,
  isFreeFirstPackage = false
) {
  const amount = Number(packageAmount);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid package amount for commission.");
  }

  if (!targetUser?.userId || !subscriptionId) {
    throw new Error("Missing targetUser or subscriptionId.");
  }

  const credited = [];

  try {
    // ======================================================
    // PART 1: DIRECT INCOME 25% + LEVEL INCOME
    // Always runs, including free first $30 package.
    // ======================================================

    let uplineId = targetUser.sponsorId;
    const visitedUsers = new Set();

    for (let level = 1; level <= 20 && uplineId; level++) {
      const currentId = String(uplineId);

      // Prevent infinite loop if sponsor chain contains a cycle.
      if (visitedUsers.has(currentId)) break;
      visitedUsers.add(currentId);

      const upline = await User.findOne({
        userId: Number(uplineId)
      }).select("userId sponsorId");

      if (!upline) break;

      const percentage =
        level === 1 ? 25 :
        level <= 10 ? 1 :
        0.5;

      const type =
        level === 1 ? "direct_income" : "level_income";

      const source =
        level === 1 ? "direct" : "level";

      const commission = Number(
        ((amount * percentage) / 100).toFixed(2)
      );

      const idempotencyKey =
        `${subscriptionId}:commission:${upline.userId}:level:${level}`;

      try {
        const txn = await Transaction.create({
          userId: upline.userId,
          type,
          source,
          amount: commission,
          package: amount,
          subscriptionId,
          fromUserId: targetUser.userId,
          idempotencyKey,
          description:
            level === 1
              ? `Direct Income 25% from ${targetUser.userId}`
              : `Level ${level} Income ${percentage}% from ${targetUser.userId}`,
          status: "completed",
          date: new Date()
        });

        const update =
          level === 1
            ? {
                $inc: {
                  directIncome: commission,
                  totalDirectIncome: commission
                }
              }
            : {
                $inc: {
                  levelIncome: commission,
                  totalLevelIncome: commission
                }
              };

        const result = await User.updateOne(
          { userId: upline.userId },
          update
        );

        if (result.matchedCount !== 1) {
          await Transaction.deleteOne({ _id: txn._id });

          throw new Error(
            `Commission balance update failed for ${upline.userId}`
          );
        }

        credited.push({
          transactionId: txn._id,
          userId: upline.userId,
          type,
          amount: commission
        });

        console.log(
          `[COMMISSION] Level ${level} | User ${upline.userId} | $${commission}`
        );

      } catch (err) {
        if (err.code === 11000) {
          console.log(`[DUPLICATE BLOCKED] ${idempotencyKey}`);
        } else {
          throw err;
        }
      }

      uplineId = upline.sponsorId;
    }

    // ======================================================
    // PART 2: NEAREST LEADER BONUS 10%
    // Skip ONLY when this is a free first package.
    // ======================================================

    if (!isFreeFirstPackage) {
      let leaderSearchId = targetUser.sponsorId;
      let nearestLeader = null;
      const leaderVisited = new Set();

      // Search upward and pay only the first exact "leader".
      while (leaderSearchId) {
        const currentId = String(leaderSearchId);

        if (leaderVisited.has(currentId)) break;
        leaderVisited.add(currentId);

        const upline = await User.findOne({
          userId: Number(leaderSearchId)
        }).select("userId sponsorId role");

        if (!upline) break;

        if (
          String(upline.role || "").toLowerCase() === "leader"
        ) {
          nearestLeader = upline;
          break;
        }

        // Skip normal users and continue upward.
        leaderSearchId = upline.sponsorId;
      }

      if (nearestLeader) {
        const leaderBonus = Number(
          ((amount * 10) / 100).toFixed(2)
        );

        const idempotencyKey =
          `${subscriptionId}:nearest-leader:${nearestLeader.userId}`;

        try {
          // Create transaction first to prevent duplicate credit.
          const txn = await Transaction.create({
            userId: nearestLeader.userId,
            type: "leader_income",
            source: "nearest_leader",
            amount: mongoose.Types.Decimal128.fromString(
              leaderBonus.toFixed(2)
            ),
            package: amount,
            subscriptionId,
            fromUserId: targetUser.userId,
            idempotencyKey,
            description: `Nearest Leader Bonus 10% from user ${targetUser.userId}`,
            status: "completed",
            date: new Date()
          });

          // 10% goes directly to walletBalance.
          const result = await User.updateOne(
            { userId: nearestLeader.userId },
            {
              $inc: {
                walletBalance: leaderBonus
              }
            }
          );

          if (result.matchedCount !== 1) {
            await Transaction.deleteOne({ _id: txn._id });

            throw new Error(
              `Leader wallet update failed for ${nearestLeader.userId}`
            );
          }

          credited.push({
            transactionId: txn._id,
            userId: nearestLeader.userId,
            type: "leader_income",
            amount: leaderBonus
          });

          console.log(
            `[NEAREST LEADER] Leader ${nearestLeader.userId} | Wallet +$${leaderBonus}`
          );

        } catch (err) {
          if (err.code === 11000) {
            console.log(`[DUPLICATE BLOCKED] ${idempotencyKey}`);
          } else {
            throw err;
          }
        }
      } else {
        console.log(
          `[NEAREST LEADER] No leader found for user ${targetUser.userId}`
        );
      }

    } else {
      console.log(
        `[NEAREST LEADER] Free first package: 10% bonus skipped for user ${targetUser.userId}`
      );
    }

    return credited;

  } catch (err) {
    await rollbackPackageCommission(credited);
    throw err;
  }
}



async function distributeRetopupCommission(
  targetUser,
  packageAmount,
  subscriptionId,
  retopupTransactionId
) {
  const amount = Number(packageAmount);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid retopup commission amount.");
  }

  const credited = [];

  try {
    // =========================================
    // DIRECT INCOME ONLY — 25%
    // =========================================

    if (targetUser.sponsorId) {
      const sponsor = await User.findOne({
        userId: Number(targetUser.sponsorId)
      }).select("userId");

      if (sponsor) {
        const commission = Number(
          ((amount * 25) / 100).toFixed(2)
        );

        const idempotencyKey =
          `${retopupTransactionId}:retopup-direct:${sponsor.userId}`;

        try {
          const txn = await Transaction.create({
            userId: sponsor.userId,
            type: "direct_income",
            source: "direct",
            amount: commission,
            package: amount,
            subscriptionId,
            fromUserId: targetUser.userId,
            idempotencyKey,
            description:
              `Retopup Direct Income 25% from ${targetUser.userId}`,
            status: "completed",
            date: new Date()
          });

          const result = await User.updateOne(
            { userId: sponsor.userId },
            {
              $inc: {
                directIncome: commission,
                totalDirectIncome: commission
              }
            }
          );

          if (result.matchedCount !== 1) {
            await Transaction.deleteOne({ _id: txn._id });
            throw new Error("Direct income credit failed.");
          }

          credited.push({
            transactionId: txn._id,
            userId: sponsor.userId,
            type: "direct_income",
            amount: commission
          });
        } catch (err) {
          if (err.code !== 11000) throw err;
        }
      }
    }

    // =========================================
    // NEAREST LEADER BONUS — 10%
    // =========================================

    let searchId = targetUser.sponsorId;
    let nearestLeader = null;
    const visited = new Set();

    while (searchId) {
      const currentId = String(searchId);

      if (visited.has(currentId)) break;
      visited.add(currentId);

      const upline = await User.findOne({
        userId: Number(searchId)
      }).select("userId sponsorId role");

      if (!upline) break;

      if (
        String(upline.role || "").toLowerCase() === "leader"
      ) {
        nearestLeader = upline;
        break;
      }

      searchId = upline.sponsorId;
    }

    if (nearestLeader) {
      const bonus = Number(
        ((amount * 10) / 100).toFixed(2)
      );

      const idempotencyKey =
        `${retopupTransactionId}:retopup-leader:${nearestLeader.userId}`;

      try {
        const txn = await Transaction.create({
          userId: nearestLeader.userId,
          type: "leader_income",
          source: "nearest_leader",
          amount: mongoose.Types.Decimal128.fromString(
            bonus.toFixed(2)
          ),
          package: amount,
          subscriptionId,
          fromUserId: targetUser.userId,
          idempotencyKey,
          description:
            `Retopup Nearest Leader Bonus 10% from ${targetUser.userId}`,
          status: "completed",
          date: new Date()
        });

        const result = await User.updateOne(
          { userId: nearestLeader.userId },
          {
            $inc: {
              walletBalance: bonus
            }
          }
        );

        if (result.matchedCount !== 1) {
          await Transaction.deleteOne({ _id: txn._id });
          throw new Error("Leader bonus credit failed.");
        }

        credited.push({
          transactionId: txn._id,
          userId: nearestLeader.userId,
          type: "leader_income",
          amount: bonus
        });
      } catch (err) {
        if (err.code !== 11000) throw err;
      }
    }

    return credited;

  } catch (error) {
    await rollbackPackageCommission(credited);
    throw error;
  }
}



// ============================================================
// COMMISSION ROLLBACK
// ============================================================

async function rollbackPackageCommission(credits) {
  for (const credit of [...(credits || [])].reverse()) {
    let update;

    if (credit.type === "direct_income") {
      update = {
        $inc: {
          directIncome: -credit.amount,
          totalDirectIncome: -credit.amount
        }
      };

    } else if (credit.type === "level_income") {
      update = {
        $inc: {
          levelIncome: -credit.amount,
          totalLevelIncome: -credit.amount
        }
      };

    } else if (credit.type === "leader_income") {
      // Reverse the Leader's 10% wallet credit.
      update = {
        $inc: {
          walletBalance: -credit.amount
        }
      };

    } else {
      continue;
    }

    await User.updateOne(
      { userId: credit.userId },
      update
    );

    await Transaction.deleteOne({
      _id: credit.transactionId
    });

    console.log(
      `[COMMISSION ROLLBACK] ${credit.type} | User ${credit.userId} | -$${credit.amount}`
    );
  }
}

 

 


async function processStageFiveRetopup({
  payerUserId,
  targetUserId,
  amount,
  originalPackageAmount,
  subscriptionId,
  minimumReserve = 0
}) {
  const packageAmount = Number(amount);
  const payerId = Number(payerUserId);
  const targetId = Number(targetUserId);
  const reserve = Number(minimumReserve || 0);
  const originalAmount = Number(originalPackageAmount);

  // Validate retopup amount
  if (![30, 60, 120, 240, 480, 960].includes(packageAmount)) {
    throw new Error("Invalid retopup package amount.");
  }

  // Validate user IDs
  if (
    !Number.isFinite(payerId) ||
    payerId <= 0 ||
    !Number.isFinite(targetId) ||
    targetId <= 0
  ) {
    throw new Error("Invalid payer or target user ID.");
  }

  // Validate wallet reserve
  if (!Number.isFinite(reserve) || reserve < 0) {
    throw new Error("Invalid minimum wallet reserve.");
  }

  // Validate original package amount
  if (
    !Number.isFinite(originalAmount) ||
    ![30, 60, 120, 240, 480, 960].includes(originalAmount)
  ) {
    throw new Error("Invalid original package amount.");
  }

  // =========================================================
  // FIND EXACT ORIGINAL SUBSCRIPTION
  // =========================================================

  let subscription;

  if (packageAmount === 30) {
    // $30 retopup MUST use the exact $30 subscription ID.
    // Never select the user's $60 or another package subscription.

    if (!subscriptionId) {
      throw new Error(
        "Original $30 subscription ID is required for retopup."
      );
    }

    // subscription = await PackageSubscription.findOne({
    //   _id: subscriptionId,
    //   userId: targetId,
    //   packageAmount: 30,
    //   status: "ACTIVE"
    // });

    subscription = await PackageSubscription.findOne({
  _id: subscriptionId,
  userId: targetId,
  packageAmount: 30,
  status: { $in: ["ACTIVE", "COMPLETED"] }
});

    if (!subscription) {
      throw new Error(
        "Selected active $30 subscription was not found."
      );
    }
  } else {
    // Preserve existing lookup behavior for other retopup amounts.
    subscription = await PackageSubscription.findOne({
      userId: targetId,
      packageAmount: originalAmount,
      status: "ACTIVE"
    }).sort({ createdAt: -1 });

    if (!subscription) {
      throw new Error(
        `No active $${originalAmount} original package subscription found.`
      );
    }
  }

  // =========================================================
  // $30 RETOPUP ELIGIBILITY
  // Stage 5 = ACHIEVED
  // Stage 6 = WAITING or RUNNING
  // Current Stage = 6
  // =========================================================

  // if (packageAmount === 30) {
  //   const stage5 = (subscription.stages || []).find(
  //     stage => Number(stage.stageNumber) === 5
  //   );

  //   const stage6 = (subscription.stages || []).find(
  //     stage => Number(stage.stageNumber) === 6
  //   );

  //   console.log("========== $30 RETOPUP DEBUG ==========");
  //   console.log("Target User:", targetId);
  //   console.log("Subscription ID:", String(subscription._id));
  //   console.log("Original Package:", subscription.packageAmount);
  //   console.log("Retopup Amount:", packageAmount);
  //   console.log("Current Stage:", subscription.currentStage);
  //   console.log("Stage 5 Status:", stage5?.status);
  //   console.log("Stage 6 Status:", stage6?.status);
  //   console.log("=======================================");

  //   if (
  //     Number(subscription.currentStage) !== 6 ||
  //     String(stage5?.status) !== "ACHIEVED" ||
  //     !["WAITING", "RUNNING"].includes(String(stage6?.status))
  //   ) {
  //     throw new Error(
  //       "Your $30 retopup is allowed only after Stage 5 is achieved and Stage 6 is WAITING or RUNNING."
  //     );
  //   }
  // }

  // $30 retopup allowed after Stage 5 is achieved.
// Any stage from Stage 6 onward can be RUNNING or ACHIEVED.
if (packageAmount === 30) {
  const stages = Array.isArray(subscription.stages)
    ? subscription.stages
    : [];

  // Check Stage 5 completion
  // const stageFive = stages.find(
  //   stage => Number(stage.stageNumber) === 5
  // );

  // const stageFiveCompleted =
  //   String(stageFive?.status || "").toUpperCase() === "ACHIEVED";

  // // Check any stage from Stage 6 onward
  // const laterStageAllowed = stages.some(stage =>
  //   Number(stage.stageNumber) >= 6 &&
  //   ["RUNNING", "ACHIEVED"].includes(
  //     String(stage.status || "").toUpperCase()
  //   )
  // );

  // if (!stageFiveCompleted || !laterStageAllowed) {
  //   throw new Error(
  //     "$30 retopup is allowed after Stage 5 is achieved and any later stage is running or achieved."
  //   );
  // }
}

  // =========================================================
  // UNIQUE RETOPUP TRANSACTION ID
  // =========================================================

  const retopupId = new mongoose.Types.ObjectId();

  const idempotencyKey =
    `${subscription._id}:retopup:${retopupId}`;

  // =========================================================
  // DEBIT PAYER WALLET
  // =========================================================

  const debitResult = await User.updateOne(
    {
      userId: payerId,
      walletBalance: {
        $gte: packageAmount + reserve
      }
    },
    {
      $inc: {
        walletBalance: -packageAmount
      }
    }
  );

  if (debitResult.modifiedCount !== 1) {
    throw new Error(
      `Insufficient balance. Required $${packageAmount}` +
      (reserve ? ` plus $${reserve} reserve.` : ".")
    );
  }

  let transaction = null;
  let capUpdated = false;
  let commissionCredits = [];

  try {
    // =======================================================
    // CREATE RETOPUP TRANSACTION
    // =======================================================

    transaction = await Transaction.create({
      _id: retopupId,
      userId: targetId,
      fromUserId: payerId,
      toUserId: targetId,
      type: "package_retopup",
      source: "same_package_retopup",
      amount: packageAmount,
      package: packageAmount,
      subscriptionId: subscription._id,
      idempotencyKey,
      description: `Same package retopup $${packageAmount}`,
      status: "completed",
      date: new Date()
    });

    // =======================================================
    // RECHECK ELIGIBILITY DURING CAP UPDATE
    // =======================================================


    const eligibilityFilter = {};

  //  const eligibilityFilter = packageAmount === 30
  // ? {
  //     $and: [
  //       {
  //         stages: {
  //           $elemMatch: {
  //             stageNumber: 5,
  //             status: "ACHIEVED"
  //           }
  //         }
  //       },
  //       {
  //         stages: {
  //           $elemMatch: {
  //             stageNumber: { $gte: 6 },
  //             status: {
  //               $in: ["RUNNING", "ACHIEVED"]
  //             }
  //           }
  //         }
  //       }
  //     ]
  //   }
  // : {};

    // =======================================================
    // UPDATE SAME SUBSCRIPTION ACCOUNTING CAP
    // No new subscription
    // No cycle reset
    // No stage reset
    // No timer reset
    // =======================================================

    // const updateResult = await PackageSubscription.updateOne(
    //   {
    //     _id: subscription._id,
    //     userId: targetId,
    //     packageAmount: packageAmount === 30 ? 30 : originalAmount,
    //     status: "ACTIVE",
    //     ...eligibilityFilter
    //   },
    //   {
    //     $inc: {
    //       accountingCapAmount: packageAmount * 2
    //     }
    //   }
    // );

    const updateResult = await PackageSubscription.updateOne(
  {
    _id: subscription._id,
    userId: targetId,
    packageAmount: packageAmount === 30 ? 30 : originalAmount,
    status: {
      $in: ["ACTIVE", "COMPLETED"]
    },
    ...eligibilityFilter
  },
  {
    $inc: {
      accountingCapAmount: packageAmount * 2
    }
  }
);

if (updateResult.modifiedCount !== 1) {
  throw new Error(
    "Retopup eligibility changed or subscription allowance update failed."
  );
}
    if (updateResult.modifiedCount !== 1) {
      throw new Error(
        "Retopup eligibility changed or subscription allowance update failed."
      );
    }

    capUpdated = true;

    // =======================================================
    // RETOPUP COMMISSION
    // Existing logic: Direct Sponsor 25% + Nearest Leader 10%
    // =======================================================

    const targetUser = await User.findOne({
      userId: targetId
    });

    if (!targetUser) {
      throw new Error("Target user not found.");
    }

    commissionCredits = await distributeRetopupCommission(
      targetUser,
      packageAmount,
      subscription._id,
      transaction._id
    );

    // =======================================================
    // GET UPDATED PAYER BALANCE
    // =======================================================

    const updatedPayer = await User.findOne({
      userId: payerId
    })
      .select("walletBalance")
      .lean();

    return {
      success: true,
      retopup: true,
      subscriptionId: subscription._id,
      transactionId: transaction._id,
      packageAmount,
      addedAllowance: packageAmount * 2,
      walletBalance: Number(updatedPayer?.walletBalance || 0)
    };

  } catch (error) {
    // =======================================================
    // ROLLBACK COMMISSION
    // =======================================================

    if (commissionCredits.length) {
      await rollbackPackageCommission(commissionCredits);
    }

    // =======================================================
    // ROLLBACK ACCOUNTING CAP
    // =======================================================

    if (capUpdated) {
      await PackageSubscription.updateOne(
        {
          _id: subscription._id
        },
        {
          $inc: {
            accountingCapAmount: -(packageAmount * 2)
          }
        }
      );
    }

    // =======================================================
    // DELETE FAILED TRANSACTION
    // =======================================================

    if (transaction) {
      await Transaction.deleteOne({
        _id: transaction._id
      });
    }

    // =======================================================
    // REFUND PAYER WALLET
    // =======================================================

    await User.updateOne(
      {
        userId: payerId
      },
      {
        $inc: {
          walletBalance: packageAmount
        }
      }
    );

    throw error;
  }
}

router.put("/topup/:userId", authMiddleware, async (req, res) => {
  let walletDebited = false;
  let packageSaved = false;
  let subscriptionId = null;
  let transactionId = null;
  let commissionCredits = [];

  let currentUserId = null;
  let targetUserId = null;
  let amount = 0;

  const now = new Date();
  const packageSteps = [30, 60, 120, 240, 480, 960];

  try {
    targetUserId = Number(req.params.userId);
    amount = Number(req.body.amount);

    const { transactionPassword } = req.body;

    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid target user ID."
      });
    }

    if (!packageSteps.includes(amount)) {
      return res.status(400).json({
        success: false,
        message: "Invalid package amount."
      });
    }

    const currentUser = await User.findOne({
      userId: req.user.userId
    });

    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: "Current user not found."
      });
    }

    currentUserId = currentUser.userId;

    if (!transactionPassword) {
      return res.status(400).json({
        success: false,
        message: "Transaction password is required."
      });
    }

    if (
      !currentUser.transactionPassword ||
      String(transactionPassword).toLowerCase() !==
      String(currentUser.transactionPassword).toLowerCase()
    ) {
      return res.status(403).json({
        success: false,
        message: "Invalid transaction password."
      });
    }

    const targetUser = await User.findOne({
      userId: targetUserId
    });

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "Target user not found."
      });
    }

    if (targetUser.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "This user account is blocked."
      });
    }

    // --------------------------------------------------------
    // SELF OR DOWNLINE PERMISSION
    // --------------------------------------------------------

    if (
      Number(currentUser.userId) !== targetUserId &&
      currentUser.role !== "admin"
    ) {
      let isDownline = false;
      let traceId = targetUser.sponsorId;
      let depth = 0;

      while (traceId && depth < 50) {
        if (Number(traceId) === Number(currentUser.userId)) {
          isDownline = true;
          break;
        }

        const upline = await User.findOne({
          userId: Number(traceId)
        })
          .select("sponsorId")
          .lean();

        traceId = upline ? upline.sponsorId : null;
        depth++;
      }

      if (!isDownline) {
        return res.status(403).json({
          success: false,
          message:
            "You can only activate your own account or eligible downline."
        });
      }
    }

    // --------------------------------------------------------
    // CHECK EXISTING SUBSCRIPTIONS
    // --------------------------------------------------------

    const previousSubscriptions = await PackageSubscription.find({
      userId: targetUserId
    })
      .select("packageAmount")
      .lean();

    const legacyPackages = Array.isArray(targetUser.packages)
      ? targetUser.packages
      : [];

    const subscriptionAmounts = previousSubscriptions.map(
      item => Number(item.packageAmount || 0)
    );

    const legacyAmounts = legacyPackages.map(
      item => Number(item.amount || 0)
    );

    const previousAmounts = [
      ...subscriptionAmounts,
      ...legacyAmounts,
      Number(targetUser.topUpAmount || 0)
    ].filter(value => packageSteps.includes(value));

    const highestPackage = previousAmounts.length
      ? Math.max(...previousAmounts)
      : 0;

    // --------------------------------------------------------
    // STAGE 5 RETOPUP CHECK
    // --------------------------------------------------------

    /*
     * Retopup is not a new package purchase.
     * It must be handled before strict package sequence.
     */

//    if (
//   highestPackage > 0 &&
//   amount === highestPackage
// ) {
//       const retopupResult = await processStageFiveRetopup({
//         payerUserId: currentUserId,
//         targetUserId,
//         amount,
//         minimumReserve: 0
//       });


if (
  highestPackage > 0 &&
  amount <= highestPackage
) {
  const retopupResult = await processStageFiveRetopup({
    payerUserId: currentUserId,
    targetUserId,
    amount,
    originalPackageAmount:
      Number(amount) === 30 ? 30 : highestPackage,
    subscriptionId: req.body.subscriptionId,
    minimumReserve: 0
  });

      return res.status(200).json({
        success: true,
        message:
          `Stage 5 retopup of $${amount} completed successfully. Stage 6 can now be checked.`,
        retopup: true,
        package: {
          subscriptionId: retopupResult.subscriptionId,
          packageAmount: amount
        },
        transactionId: retopupResult.transactionId,
        walletBalance: retopupResult.walletBalance
      });
    }

    // --------------------------------------------------------
    // STRICT PACKAGE SEQUENCE
    // --------------------------------------------------------

    const currentIndex = packageSteps.indexOf(highestPackage);

    const nextPackage = highestPackage === 0
      ? packageSteps[0]
      : packageSteps[currentIndex + 1];

    if (!nextPackage) {
      return res.status(400).json({
        success: false,
        message: "You have already completed all package levels."
      });
    }

    if (amount !== nextPackage) {
      return res.status(400).json({
        success: false,
        message:
          `You must purchase the $${nextPackage} package next. Follow the package sequence.`
      });
    }

    const purchaseType = highestPackage === 0
      ? "FIRST_PURCHASE"
      : "UPGRADE";

    const cycleNumber = 1;

    // --------------------------------------------------------
    // NORMAL WALLET DEDUCTION
    // --------------------------------------------------------

    const debitResult = await User.updateOne(
      {
        userId: currentUserId,
        walletBalance: { $gte: amount }
      },
      {
        $inc: {
          walletBalance: -amount
        }
      }
    );

    if (debitResult.modifiedCount !== 1) {
      return res.status(400).json({
        success: false,
        message:
          `Insufficient wallet balance. Required: $${amount}.`
      });
    }

    walletDebited = true;

    // --------------------------------------------------------
    // SAVE PACKAGE TO USER
    // --------------------------------------------------------

    const packageEntry = {
      plan: "Global Auto-Pool",
      amount,
      startDate: now,
      withdrawn: 0
    };

    targetUser.packages = targetUser.packages || [];
    targetUser.packages.push(packageEntry);

    targetUser.topUpAmount = Math.max(
      Number(targetUser.topUpAmount || 0),
      amount
    );

    targetUser.isToppedUp = true;

    if (!targetUser.topUpDate) {
      targetUser.topUpDate = now;
    }

    targetUser.updatedAt = now;

    await targetUser.save();
    packageSaved = true;

    // --------------------------------------------------------
    // CREATE SUBSCRIPTION
    // --------------------------------------------------------

    const subscription = await PackageSubscription.create({
      userId: targetUserId,
      packageAmount: amount,
      purchaseType,
      cycleNumber,

      status: "ACTIVE",
      purchasedAt: now,
      activatedAt: now,

      accountingCapAmount: amount * 2,
      recordedActivityAmount: 0,

      stage5RetopupAmount: 0,
      stage5RetopupPaidAt: null,
      stage5RetopupTransactionId: null,
      stage5RetopupConfirmed: false,

      timer: {
        durationSeconds: 0,
        startedAt: null,
        endsAt: null,
        pausedAt: null,
        totalPausedSeconds: 0
      },

      notes: `Purchased by user ${currentUserId}`
    });

    subscriptionId = subscription._id;

    // --------------------------------------------------------
    // CREATE TOPUP TRANSACTION
    // --------------------------------------------------------

    const transaction = await Transaction.create({
      userId: targetUserId,
      type: "topup",
      amount,

      fromUserId: currentUserId,
      toUserId: targetUserId,

      package: amount,
      plan: "Global Auto-Pool",

      subscriptionId: subscription._id,

      description:
        `Package ${purchaseType}: $${amount}`,

      status: "completed",
      date: now
    });

    transactionId = transaction._id;

    subscription.transactionId = transaction._id;
    await subscription.save();

    // --------------------------------------------------------
    // COMMISSION DISTRIBUTION
    // Existing commission helper is retained.
    // --------------------------------------------------------

    commissionCredits = await distributePackageCommission(
      targetUser,
      amount,
      subscription._id
    );

    // Save first successful top-up only for Royalty timer
// Save first successful top-up only for Royalty timer
await User.updateOne(
  {
    userId: targetUserId,
    firstTopUpAt: null
  },
  {
    $set: {
      firstTopUpAt: now,
      firstTopUpAmount: amount
    }
  }
);
    // --------------------------------------------------------
    // SUCCESS
    // --------------------------------------------------------

    commissionCredits = [];
    walletDebited = false;
    packageSaved = false;
    subscriptionId = null;
    transactionId = null;

    const freshWallet = await User.findOne({
      userId: currentUserId
    })
      .select("walletBalance")
      .lean();

    return res.status(200).json({
      success: true,
      message:
        `Package of $${amount} activated successfully.`,

      retopup: false,

      package: {
        subscriptionId: subscription._id,
        userId: targetUserId,
        packageAmount: amount,
        purchaseType,
        cycleNumber,
        status: subscription.status
      },

      walletBalance: Number(freshWallet?.walletBalance || 0),
      transactionId: transaction._id
    });

  } catch (err) {
    console.error("Normal Top-up Error:", err);

    try {
      if (commissionCredits.length) {
        await rollbackPackageCommission(commissionCredits);
      }

      if (transactionId) {
        await Transaction.deleteOne({
          _id: transactionId
        });
      }

      if (subscriptionId) {
        await PackageSubscription.deleteOne({
          _id: subscriptionId
        });
      }

      if (packageSaved) {
        await User.updateOne(
          { userId: targetUserId },
          {
            $pull: {
              packages: {
                amount,
                startDate: now,
                plan: "Global Auto-Pool"
              }
            }
          }
        );
      }

      if (walletDebited && currentUserId) {
        await User.updateOne(
          { userId: currentUserId },
          {
            $inc: {
              walletBalance: amount
            }
          }
        );
      }

    } catch (rollbackError) {
      console.error(
        "Normal top-up rollback error:",
        rollbackError
      );
    }

    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message:
          err.message || "Top-up failed. Please check wallet and package records."
      });
    }
  }
});

// ============================================================
// LEADER TOP-UP ROUTE
// ============================================================




// ============================================================
// LEADER TOP-UP ROUTE
// Supports:
// 1. Free first $30 for leader self/direct referral
// 2. Paid package upgrades
// 3. Same-package Stage 5 retopup
// 4. Maintains $30 minimum wallet reserve
// ============================================================

router.put("/leader-topup/:userId", authMiddleware, async (req, res) => {
  let walletDebited = false;
  let packageSaved = false;
  let subscriptionId = null;
  let transactionId = null;
  let commissionCredits = [];

  let currentUserId = null;
  let targetUserId = null;
  let amount = 0;

  let isFreeFirstPackage = false;

  const now = new Date();

  const LEADER_MINIMUM_RESERVE = 30;
  const packageSteps = [30, 60, 120, 240, 480, 960];

  try {
    // --------------------------------------------------------
    // VALIDATE TARGET AND AMOUNT
    // --------------------------------------------------------

    targetUserId = Number(req.params.userId);
    amount = Number(req.body.amount);

    const { transactionPassword } = req.body;

    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid target user ID."
      });
    }

    if (!packageSteps.includes(amount)) {
      return res.status(400).json({
        success: false,
        message: "Invalid package amount."
      });
    }

    // --------------------------------------------------------
    // FIND LEADER
    // --------------------------------------------------------

    const currentUser = await User.findOne({
      userId: req.user.userId
    });

    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: "Current user not found."
      });
    }

    currentUserId = currentUser.userId;

    if (currentUser.role !== "leader") {
      return res.status(403).json({
        success: false,
        message: "Only leaders can use this route."
      });
    }

    // --------------------------------------------------------
    // TRANSACTION PASSWORD
    // --------------------------------------------------------

    if (!transactionPassword) {
      return res.status(400).json({
        success: false,
        message: "Transaction password is required."
      });
    }

    if (
      !currentUser.transactionPassword ||
      String(transactionPassword).toLowerCase() !==
      String(currentUser.transactionPassword).toLowerCase()
    ) {
      return res.status(403).json({
        success: false,
        message: "Invalid transaction password."
      });
    }

    // --------------------------------------------------------
    // FIND TARGET
    // --------------------------------------------------------

    const targetUser = await User.findOne({
      userId: targetUserId
    });

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "Target user not found."
      });
    }

    if (targetUser.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "This user account is blocked."
      });
    }

    // --------------------------------------------------------
    // SELF / DIRECT / DOWNLINE CHECK
    // --------------------------------------------------------

    const isSelfActivation =
      Number(targetUser.userId) === Number(currentUserId);

    const isDirectReferral =
      Number(targetUser.sponsorId) === Number(currentUserId);

    let isDownline = false;

    if (isSelfActivation) {
      isDownline = true;
    } else {
      let checkUplineId = targetUser.sponsorId;
      let depth = 1;

      while (checkUplineId && depth <= 50) {
        if (Number(checkUplineId) === Number(currentUserId)) {
          isDownline = true;
          break;
        }

        const nextNode = await User.findOne({
          userId: Number(checkUplineId)
        })
          .select("sponsorId")
          .lean();

        if (!nextNode) {
          break;
        }

        checkUplineId = nextNode.sponsorId;
        depth++;
      }
    }

    if (!isDownline) {
      return res.status(403).json({
        success: false,
        message:
          "You can only activate yourself or users from your own downline. Upline and crossline activation is not allowed."
      });
    }

    // --------------------------------------------------------
    // CHECK PREVIOUS PACKAGES
    // --------------------------------------------------------

    const previousSubscriptions = await PackageSubscription.find({
      userId: targetUserId
    })
      .select("packageAmount")
      .lean();

    const legacyPackages = Array.isArray(targetUser.packages)
      ? targetUser.packages
      : [];

    const subscriptionAmounts = previousSubscriptions.map(
      item => Number(item.packageAmount || 0)
    );

    const legacyAmounts = legacyPackages.map(
      item => Number(item.amount || 0)
    );

    const previousAmounts = [
      ...subscriptionAmounts,
      ...legacyAmounts,
      Number(targetUser.topUpAmount || 0)
    ].filter(value => packageSteps.includes(value));

    const highestPackage = previousAmounts.length
      ? Math.max(...previousAmounts)
      : 0;

    // --------------------------------------------------------
    // STAGE 5 RETOPUP CHECK
    // --------------------------------------------------------

    /*
     * Same package amount + existing package means
     * check for Stage 5 retopup before upgrade sequence.
     */

 if (
  highestPackage > 0 &&
  amount <= highestPackage
) {
  const retopupResult = await processStageFiveRetopup({
    payerUserId: currentUserId,
    targetUserId,
    amount,
    originalPackageAmount:
      Number(amount) === 30 ? 30 : highestPackage,
    subscriptionId: req.body.subscriptionId,
    minimumReserve: LEADER_MINIMUM_RESERVE
  });
      const freshLeader = await User.findOne({
        userId: currentUserId
      })
        .select("walletBalance")
        .lean();

      const finalBalance = Number(
        freshLeader?.walletBalance || 0
      );

      return res.status(200).json({
        success: true,

        message:
          `Stage 5 retopup of $${amount} completed successfully.`,

        retopup: true,

        package: {
          subscriptionId: retopupResult.subscriptionId,
          packageAmount: amount
        },

        transactionId: retopupResult.transactionId,

        walletBalance: finalBalance,

        minimumReserve: LEADER_MINIMUM_RESERVE,

        maximumSpendable: Math.max(
          0,
          finalBalance - LEADER_MINIMUM_RESERVE
        )
      });
    }

    // --------------------------------------------------------
    // STRICT PACKAGE SEQUENCE
    // --------------------------------------------------------

    const currentIndex = packageSteps.indexOf(highestPackage);

    const nextPackage = highestPackage === 0
      ? packageSteps[0]
      : packageSteps[currentIndex + 1];

    if (!nextPackage) {
      return res.status(400).json({
        success: false,
        message:
          "This user has already completed all package levels."
      });
    }

    if (amount !== nextPackage) {
      return res.status(400).json({
        success: false,
        message:
          `This user must purchase the $${nextPackage} package next. Follow the package sequence.`
      });
    }

    // --------------------------------------------------------
    // FREE FIRST $30 RULE
    // --------------------------------------------------------

    isFreeFirstPackage =
      amount === 30 &&
      highestPackage === 0 &&
      (isSelfActivation || isDirectReferral);

    const purchaseType = highestPackage === 0
      ? "FIRST_PURCHASE"
      : "UPGRADE";

    const cycleNumber = 1;

    // --------------------------------------------------------
    // LEADER WALLET RESERVE
    // --------------------------------------------------------

    const latestLeader = await User.findOne({
      userId: currentUserId
    })
      .select("walletBalance")
      .lean();

    if (!latestLeader) {
      return res.status(404).json({
        success: false,
        message: "Leader account not found."
      });
    }

    const freshLeaderBalance = Number(
      latestLeader.walletBalance || 0
    );

    const maximumSpendable = Math.max(
      0,
      freshLeaderBalance - LEADER_MINIMUM_RESERVE
    );

    // --------------------------------------------------------
    // PAID ACTIVATION
    // --------------------------------------------------------

    if (!isFreeFirstPackage) {
      const requiredWalletBalance =
        amount + LEADER_MINIMUM_RESERVE;

      if (freshLeaderBalance < requiredWalletBalance) {
        return res.status(400).json({
          success: false,

          message:
            `Insufficient wallet balance. Package cost: $${amount}. You must keep $30 in your wallet. Total required: $${requiredWalletBalance}.`,

          walletBalance: freshLeaderBalance,
          packageAmount: amount,
          minimumReserve: LEADER_MINIMUM_RESERVE,
          maximumSpendable
        });
      }

      const debitResult = await User.updateOne(
        {
          userId: currentUserId,
          walletBalance: {
            $gte: requiredWalletBalance
          }
        },
        {
          $inc: {
            walletBalance: -amount
          }
        }
      );

      if (debitResult.modifiedCount !== 1) {
        return res.status(400).json({
          success: false,
          message:
            "Wallet balance changed. Please refresh and try again."
        });
      }

      walletDebited = true;
    }

    // --------------------------------------------------------
    // SAVE PACKAGE
    // --------------------------------------------------------

    const packageEntry = {
      plan: "Global Auto-Pool",
      amount,
      startDate: now,
      withdrawn: 0
    };

    targetUser.packages = targetUser.packages || [];
    targetUser.packages.push(packageEntry);

    targetUser.topUpAmount = Math.max(
      Number(targetUser.topUpAmount || 0),
      amount
    );

    targetUser.isToppedUp = true;
    targetUser.topUpDate = targetUser.topUpDate || now;
    targetUser.updatedAt = now;

    await targetUser.save();
    packageSaved = true;

    // --------------------------------------------------------
    // CREATE SUBSCRIPTION
    // --------------------------------------------------------

    const subscription = await PackageSubscription.create({
      userId: targetUserId,
      packageAmount: amount,
      purchaseType,
      cycleNumber,

      status: "ACTIVE",
      purchasedAt: now,
      activatedAt: now,

      accountingCapAmount: amount * 2,
      recordedActivityAmount: 0,

      stage5RetopupAmount: 0,
      stage5RetopupPaidAt: null,
      stage5RetopupTransactionId: null,
      stage5RetopupConfirmed: false,

      timer: {
        durationSeconds: 0,
        startedAt: null,
        endsAt: null,
        pausedAt: null,
        totalPausedSeconds: 0
      },

      notes: isSelfActivation
        ? `Self package activated by  ${currentUserId}`
        : isDirectReferral
          ? `Direct referral package activated by  ${currentUserId}`
          : `Downline package activated by  ${currentUserId}`
    });

    subscriptionId = subscription._id;

    // --------------------------------------------------------
    // CREATE TOPUP TRANSACTION
    // --------------------------------------------------------

    const transaction = await Transaction.create({
      userId: targetUserId,

      type: "topup",
      amount,

      fromUserId: currentUserId,
      toUserId: targetUserId,

      package: amount,
      plan: "Global Auto-Pool",

      subscriptionId: subscription._id,

      description: isFreeFirstPackage
        ? `Free first $30 package activated by  ${currentUserId}`
        : `Leader package ${purchaseType}: $${amount}`,

      status: "completed",
      date: now
    });

    transactionId = transaction._id;

    subscription.transactionId = transaction._id;
    await subscription.save();

    // --------------------------------------------------------
    // COMMISSION DISTRIBUTION
    // --------------------------------------------------------

    // commissionCredits = await distributePackageCommission(
    //   targetUser,
    //   amount,
    //   subscription._id
    // );
commissionCredits = await distributePackageCommission(
  targetUser,
  amount,
  subscription._id,
  isFreeFirstPackage
);

    // Save first successful top-up only for Royalty timer
// Save first successful top-up only for Royalty timer
await User.updateOne(
  {
    userId: targetUserId,
    firstTopUpAt: null
  },
  {
    $set: {
      firstTopUpAt: now,
      firstTopUpAmount: amount
    }
  }
);

    // --------------------------------------------------------
    // SUCCESS
    // --------------------------------------------------------

    commissionCredits = [];
    walletDebited = false;
    packageSaved = false;
    subscriptionId = null;
    transactionId = null;

    const freshWallet = await User.findOne({
      userId: currentUserId
    })
      .select("walletBalance")
      .lean();

    const finalWalletBalance = Number(
      freshWallet?.walletBalance || 0
    );

    return res.status(200).json({
      success: true,

      message: isFreeFirstPackage
        ? "First $30 package activated successfully without wallet deduction."
        : `Package of $${amount} activated successfully. $30 minimum wallet reserve maintained.`,

      freePackage: isFreeFirstPackage,
      retopup: false,

      activationType: isSelfActivation
        ? "SELF"
        : isDirectReferral
          ? "DIRECT_REFERRAL"
          : "DOWNLINE",

      package: {
        subscriptionId: subscription._id,
        userId: targetUserId,
        packageAmount: amount,
        purchaseType,
        cycleNumber,
        status: subscription.status
      },

      walletBalance: finalWalletBalance,

      minimumReserve: LEADER_MINIMUM_RESERVE,

      maximumSpendable: Math.max(
        0,
        finalWalletBalance - LEADER_MINIMUM_RESERVE
      ),

      transactionId: transaction._id
    });

  } catch (err) {
    console.error("Leader Top-up Error:", err);

    try {
      if (commissionCredits.length) {
        await rollbackPackageCommission(commissionCredits);
      }

      if (transactionId) {
        await Transaction.deleteOne({
          _id: transactionId
        });
      }

      if (subscriptionId) {
        await PackageSubscription.deleteOne({
          _id: subscriptionId
        });
      }

      if (packageSaved) {
        await User.updateOne(
          { userId: targetUserId },
          {
            $pull: {
              packages: {
                amount,
                startDate: now,
                plan: "Global Auto-Pool"
              }
            }
          }
        );
      }

      if (walletDebited && currentUserId) {
        await User.updateOne(
          { userId: currentUserId },
          {
            $inc: {
              walletBalance: amount
            }
          }
        );
      }

    } catch (rollbackError) {
      console.error(
        "Leader top-up rollback error:",
        rollbackError
      );
    }

    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message:
          err.message || "Leader top-up failed. Please check wallet and package records."
      });
    }
  }
});
// Backend Route: promo-dummy-topup
// ✅ PROMO DUMMY TOPUP - FIXED & ROBUST
// ✅ UPDATED BACKEND ROUTE (Using DummyTransaction Model)
// 🚀 PROMO USER TOPUP ROUTE (Strictly for Showcase/Screenshot Popup)
// 🚀 PROMO USER TOPUP ROUTE (Strictly for Today's Fake IDs)





// router.put("/topup/:userId", authMiddleware, async (req, res) => {
//   let walletDebited = false;
//   let packageSaved = false;
//   let subscriptionId = null;
//   let transactionId = null;
//   let commissionCredits = [];

//   let currentUserId = null;
//   let targetUserId = null;
//   let amount = 0;

//   const now = new Date();

//   try {
//     targetUserId = Number(req.params.userId);
//     amount = Number(req.body.amount);

//     const { transactionPassword } = req.body;

//     const packageSteps = [30, 60, 120, 240, 480, 960];

//     if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
//       return res.status(400).json({
//         message: "Invalid target user ID."
//       });
//     }

//     if (!packageSteps.includes(amount)) {
//       return res.status(400).json({
//         message: "Invalid package amount."
//       });
//     }

//     const currentUser = await User.findOne({
//       userId: req.user.userId
//     });

//     if (!currentUser) {
//       return res.status(404).json({
//         message: "Current user not found."
//       });
//     }

//     currentUserId = currentUser.userId;

//     if (!transactionPassword) {
//       return res.status(400).json({
//         message: "Transaction password is required."
//       });
//     }

//     if (
//       !currentUser.transactionPassword ||
//       String(transactionPassword).toLowerCase() !==
//       String(currentUser.transactionPassword).toLowerCase()
//     ) {
//       return res.status(403).json({
//         message: "Invalid transaction password."
//       });
//     }

//     const targetUser = await User.findOne({
//       userId: targetUserId
//     });

//     if (!targetUser) {
//       return res.status(404).json({
//         message: "Target user not found."
//       });
//     }

//     if (targetUser.isBlocked) {
//       return res.status(403).json({
//         message: "This user account is blocked."
//       });
//     }

//     // SELF OR DOWNLINE PERMISSION
//     if (
//       Number(currentUser.userId) !== targetUserId &&
//       currentUser.role !== "admin"
//     ) {
//       let isDownline = false;
//       let traceId = targetUser.sponsorId;
//       let depth = 0;

//       while (traceId && depth < 50) {
//         if (Number(traceId) === Number(currentUser.userId)) {
//           isDownline = true;
//           break;
//         }

//         const upline = await User.findOne({
//           userId: Number(traceId)
//         }).select("sponsorId").lean();

//         traceId = upline ? upline.sponsorId : null;
//         depth++;
//       }

//       if (!isDownline) {
//         return res.status(403).json({
//           message: "You can only activate your own account or eligible downline."
//         });
//       }
//     }

//     // STRICT PACKAGE SEQUENCE
//     const previousSubscriptions = await PackageSubscription.find({
//       userId: targetUserId
//     }).select("packageAmount").lean();

//     const legacyPackages = Array.isArray(targetUser.packages)
//       ? targetUser.packages
//       : [];

//     const subscriptionAmounts = previousSubscriptions.map(
//       item => Number(item.packageAmount || 0)
//     );

//     const legacyAmounts = legacyPackages.map(
//       item => Number(item.amount || 0)
//     );

//     const previousAmounts = [
//       ...subscriptionAmounts,
//       ...legacyAmounts,
//       Number(targetUser.topUpAmount || 0)
//     ].filter(value => packageSteps.includes(value));

//     const highestPackage = previousAmounts.length
//       ? Math.max(...previousAmounts)
//       : 0;

//     const currentIndex = packageSteps.indexOf(highestPackage);

//     const nextPackage = highestPackage === 0
//       ? packageSteps[0]
//       : packageSteps[currentIndex + 1];

//     if (!nextPackage) {
//       return res.status(400).json({
//         message: "You have already completed all package levels."
//       });
//     }

//     if (amount !== nextPackage) {
//       return res.status(400).json({
//         message: `You must purchase the $${nextPackage} package next. Follow the package sequence.`
//       });
//     }

//     const purchaseType = highestPackage === 0
//       ? "FIRST_PURCHASE"
//       : "UPGRADE";

//     const cycleNumber = 1;

//     // WALLET DEDUCTION
//     const debitResult = await User.updateOne(
//       {
//         userId: currentUserId,
//         walletBalance: { $gte: amount }
//       },
//       {
//         $inc: { walletBalance: -amount }
//       }
//     );

//     if (debitResult.modifiedCount !== 1) {
//       return res.status(400).json({
//         message: `Insufficient wallet balance. Required: $${amount}.`
//       });
//     }

//     walletDebited = true;

//     // SAVE PACKAGE
//     const packageEntry = {
//       plan: "Global Auto-Pool",
//       amount,
//       startDate: now,
//       withdrawn: 0
//     };

//     targetUser.packages = targetUser.packages || [];
//     targetUser.packages.push(packageEntry);

//     targetUser.topUpAmount = Math.max(
//       Number(targetUser.topUpAmount || 0),
//       amount
//     );

//     targetUser.isToppedUp = true;

//     if (!targetUser.topUpDate) {
//       targetUser.topUpDate = now;
//     }

//     targetUser.updatedAt = now;

//     await targetUser.save();
//     packageSaved = true;

//     // CREATE PACKAGE SUBSCRIPTION
//     const subscription = await PackageSubscription.create({
//       userId: targetUserId,
//       packageAmount: amount,
//       purchaseType,
//       cycleNumber,
//       status: "ACTIVE",
//       purchasedAt: now,
//       activatedAt: now,
//       accountingCapAmount: amount * 2,
//       recordedActivityAmount: 0,
//       timer: {
//         durationSeconds: 0,
//         startedAt: null,
//         endsAt: null,
//         pausedAt: null,
//         totalPausedSeconds: 0
//       },
//       notes: `Purchased by user ${currentUserId}`
//     });

//     subscriptionId = subscription._id;

//     // TOP-UP TRANSACTION
//     const transaction = await Transaction.create({
//       userId: targetUserId,
//       type: "topup",
//       amount,
//       fromUserId: currentUserId,
//       toUserId: targetUserId,
//       package: amount,
//       plan: "Global Auto-Pool",
//       description: `Package ${purchaseType}: $${amount}`,
//       status: "completed",
//       date: now
//     });

//     transactionId = transaction._id;

//     subscription.transactionId = transaction._id;
//     await subscription.save();

//     // CREDIT DIRECT 25% + LEVEL 2-20
//     commissionCredits = await distributePackageCommission(
//       targetUser,
//       amount,
//       subscription._id
//     );

//     // SUCCESS
//     commissionCredits = [];
//     walletDebited = false;
//     packageSaved = false;
//     subscriptionId = null;
//     transactionId = null;

//     const freshWallet = await User.findOne({
//       userId: currentUserId
//     }).select("walletBalance").lean();

//     return res.json({
//       success: true,
//       message: `Package of $${amount} activated successfully.`,
//       package: {
//         subscriptionId: subscription._id,
//         userId: targetUserId,
//         packageAmount: amount,
//         purchaseType,
//         cycleNumber,
//         status: subscription.status
//       },
//       walletBalance: Number(freshWallet?.walletBalance || 0),
//       transactionId: transaction._id
//     });

//   } catch (err) {
//     console.error("Normal Top-up Error:", err);

//     try {
//       if (commissionCredits.length) {
//         await rollbackPackageCommission(commissionCredits);
//       }

//       if (transactionId) {
//         await Transaction.deleteOne({ _id: transactionId });
//       }

//       if (subscriptionId) {
//         await PackageSubscription.deleteOne({
//           _id: subscriptionId
//         });
//       }

//       if (packageSaved) {
//         await User.updateOne(
//           { userId: targetUserId },
//           {
//             $pull: {
//               packages: {
//                 amount,
//                 startDate: now,
//                 plan: "Global Auto-Pool"
//               }
//             }
//           }
//         );
//       }

//       if (walletDebited && currentUserId) {
//         await User.updateOne(
//           { userId: currentUserId },
//           {
//             $inc: { walletBalance: amount }
//           }
//         );
//       }

//     } catch (rollbackError) {
//       console.error("Top-up rollback error:", rollbackError);
//     }

//     if (!res.headersSent) {
//       return res.status(500).json({
//         message: "Top-up failed. Please check wallet and package records."
//       });
//     }
//   }
// });


// router.put("/leader-topup/:userId", authMiddleware, async (req, res) => {
//   let walletDebited = false;
//   let packageSaved = false;
//   let subscriptionId = null;
//   let transactionId = null;
//   let commissionCredits = [];

//   let currentUserId = null;
//   let targetUserId = null;
//   let amount = 0;

//   let isFreeFirstPackage = false;
//   let now = new Date();

//   const LEADER_MINIMUM_RESERVE = 30;
//   const packageSteps = [30, 60, 120, 240, 480, 960];

//   try {
//     // ==========================================
//     // 1. VALIDATE TARGET USER AND PACKAGE
//     // ==========================================

//     targetUserId = Number(req.params.userId);
//     amount = Number(req.body.amount);

//     const { transactionPassword } = req.body;

//     if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid target user ID."
//       });
//     }

//     if (!packageSteps.includes(amount)) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid package amount."
//       });
//     }

//     // ==========================================
//     // 2. FIND CURRENT LEADER
//     // ==========================================

//     const currentUser = await User.findOne({
//       userId: req.user.userId
//     });

//     if (!currentUser) {
//       return res.status(404).json({
//         success: false,
//         message: "Current user not found."
//       });
//     }

//     currentUserId = currentUser.userId;

//     if (String(currentUser.role).toLowerCase() !== "leader") {
//       return res.status(403).json({
//         success: false,
//         message: "Only leaders can use this route."
//       });
//     }

//     // ==========================================
//     // 3. TRANSACTION PASSWORD
//     // ==========================================

//     if (!transactionPassword) {
//       return res.status(400).json({
//         success: false,
//         message: "Transaction password is required."
//       });
//     }

//     if (
//       !currentUser.transactionPassword ||
//       String(transactionPassword).toLowerCase() !==
//       String(currentUser.transactionPassword).toLowerCase()
//     ) {
//       return res.status(403).json({
//         success: false,
//         message: "Invalid transaction password."
//       });
//     }

//     // ==========================================
//     // 4. FIND TARGET USER
//     // ==========================================

//     const targetUser = await User.findOne({
//       userId: targetUserId
//     });

//     if (!targetUser) {
//       return res.status(404).json({
//         success: false,
//         message: "Target user not found."
//       });
//     }

//     if (targetUser.isBlocked) {
//       return res.status(403).json({
//         success: false,
//         message: "This user account is blocked."
//       });
//     }

//     // ==========================================
//     // 5. SELF / DIRECT / ANY DOWNLINE CHECK
//     // ==========================================

//     const isSelfActivation =
//       Number(targetUser.userId) === Number(currentUserId);

//     const isDirectReferral =
//       Number(targetUser.sponsorId) === Number(currentUserId);

//     let isDownline = false;

//     if (isSelfActivation) {
//       isDownline = true;
//     } else {
//       // Check target user's complete upline chain.
//       // Leader must exist anywhere in target's upline.

//       let checkUplineId = targetUser.sponsorId;
//       let depth = 1;

//       while (checkUplineId && depth <= 50) {
//         if (Number(checkUplineId) === Number(currentUserId)) {
//           isDownline = true;
//           break;
//         }

//         const nextNode = await User.findOne({
//           userId: Number(checkUplineId)
//         }).select("sponsorId").lean();

//         if (!nextNode) {
//           break;
//         }

//         checkUplineId = nextNode.sponsorId;
//         depth++;
//       }
//     }

//     if (!isDownline) {
//       return res.status(403).json({
//         success: false,
//         message: "You can only activate yourself or users from your own downline. Upline and crossline activation is not allowed."
//       });
//     }

//     // ==========================================
//     // 6. CHECK PREVIOUS PACKAGES
//     // ==========================================

//     const previousSubscriptions = await PackageSubscription.find({
//       userId: targetUserId
//     }).select("packageAmount").lean();

//     const legacyPackages = Array.isArray(targetUser.packages)
//       ? targetUser.packages
//       : [];

//     const subscriptionAmounts = previousSubscriptions.map(
//       item => Number(item.packageAmount || 0)
//     );

//     const legacyAmounts = legacyPackages.map(
//       item => Number(item.amount || 0)
//     );

//     const previousAmounts = [
//       ...subscriptionAmounts,
//       ...legacyAmounts,
//       Number(targetUser.topUpAmount || 0)
//     ].filter(value => packageSteps.includes(value));

//     const highestPackage = previousAmounts.length
//       ? Math.max(...previousAmounts)
//       : 0;

//     // ==========================================
//     // 7. STRICT PACKAGE SEQUENCE
//     // ==========================================

//     const currentIndex = packageSteps.indexOf(highestPackage);

//     const nextPackage = highestPackage === 0
//       ? packageSteps[0]
//       : packageSteps[currentIndex + 1];

//     if (!nextPackage) {
//       return res.status(400).json({
//         success: false,
//         message: "This user has already completed all package levels."
//       });
//     }

//     if (amount !== nextPackage) {
//       return res.status(400).json({
//         success: false,
//         message: `This user must purchase the $${nextPackage} package next. Follow the package sequence.`
//       });
//     }

//     // ==========================================
//     // 8. FREE FIRST $30 PACKAGE RULE
//     // ==========================================

//     // FREE only for:
//     // 1. Leader's own first $30 package.
//     // 2. Each direct referral's first $30 package.
//     //
//     // Level 2+ downline first $30 is PAID.

//     isFreeFirstPackage =
//       amount === 30 &&
//       highestPackage === 0 &&
//       (isSelfActivation || isDirectReferral);

//     const purchaseType = highestPackage === 0
//       ? "FIRST_PURCHASE"
//       : "UPGRADE";

//     const cycleNumber = 1;

//     // ==========================================
//     // 9. LEADER WALLET RESERVE CHECK
//     // ==========================================

//     const latestLeader = await User.findOne({
//       userId: currentUserId
//     }).select("walletBalance").lean();

//     if (!latestLeader) {
//       return res.status(404).json({
//         success: false,
//         message: "Leader account not found."
//       });
//     }

//     const freshLeaderBalance = Number(
//       latestLeader.walletBalance || 0
//     );

//     const maximumSpendable = Math.max(
//       0,
//       freshLeaderBalance - LEADER_MINIMUM_RESERVE
//     );

//     // ==========================================
//     // 10. FREE OR PAID ACTIVATION
//     // ==========================================

//     if (!isFreeFirstPackage) {

//       // Paid activation:
//       // Package amount + $30 reserve required.

//       const requiredWalletBalance =
//         amount + LEADER_MINIMUM_RESERVE;

//       if (freshLeaderBalance < requiredWalletBalance) {
//         return res.status(400).json({
//           success: false,

//           message:
//             `Insufficient wallet balance. Package cost: $${amount}. You must keep $30 in your wallet. Total required: $${requiredWalletBalance}.`,

//           walletBalance: freshLeaderBalance,
//           packageAmount: amount,
//           minimumReserve: LEADER_MINIMUM_RESERVE,
//           maximumSpendable
//         });
//       }

//       // ATOMIC WALLET DEDUCTION
//       const debitResult = await User.updateOne(
//         {
//           userId: currentUserId,
//           walletBalance: {
//             $gte: requiredWalletBalance
//           }
//         },
//         {
//           $inc: {
//             walletBalance: -amount
//           }
//         }
//       );

//       if (debitResult.modifiedCount !== 1) {
//         const latestBalanceUser = await User.findOne({
//           userId: currentUserId
//         }).select("walletBalance").lean();

//         const latestBalance = Number(
//           latestBalanceUser?.walletBalance || 0
//         );

//         return res.status(400).json({
//           success: false,
//           message: "Wallet balance changed. Please refresh and try again.",
//           walletBalance: latestBalance,
//           minimumReserve: LEADER_MINIMUM_RESERVE,
//           maximumSpendable: Math.max(
//             0,
//             latestBalance - LEADER_MINIMUM_RESERVE
//           )
//         });
//       }

//       walletDebited = true;
//     }

//     // ==========================================
//     // 11. SAVE TARGET USER PACKAGE
//     // ==========================================

//     const packageEntry = {
//       plan: "Global Auto-Pool",
//       amount,
//       startDate: now,
//       withdrawn: 0
//     };

//     targetUser.packages = targetUser.packages || [];
//     targetUser.packages.push(packageEntry);

//     targetUser.topUpAmount = Math.max(
//       Number(targetUser.topUpAmount || 0),
//       amount
//     );

//     targetUser.isToppedUp = true;
//     targetUser.topUpDate = targetUser.topUpDate || now;
//     targetUser.updatedAt = now;

//     await targetUser.save();

//     packageSaved = true;

//     // ==========================================
//     // 12. CREATE PACKAGE SUBSCRIPTION
//     // ==========================================

//     const subscription = await PackageSubscription.create({
//       userId: targetUserId,
//       packageAmount: amount,
//       purchaseType,
//       cycleNumber,
//       status: "ACTIVE",
//       purchasedAt: now,
//       activatedAt: now,
//       accountingCapAmount: amount * 2,
//       recordedActivityAmount: 0,

//       timer: {
//         durationSeconds: 0,
//         startedAt: null,
//         endsAt: null,
//         pausedAt: null,
//         totalPausedSeconds: 0
//       },

//       notes: isSelfActivation
//         ? `Self package activated by leader ${currentUserId}`
//         : isDirectReferral
//           ? `Direct referral package activated by leader ${currentUserId}`
//           : `Downline package activated by leader ${currentUserId}`
//     });

//     subscriptionId = subscription._id;

//     // ==========================================
//     // 13. CREATE TOP-UP TRANSACTION
//     // ==========================================

//     const transaction = await Transaction.create({
//       userId: targetUserId,
//       type: "topup",
//       amount,
//       fromUserId: currentUserId,
//       toUserId: targetUserId,
//       package: amount,
//       plan: "Global Auto-Pool",

//       description: isFreeFirstPackage
//         ? `Free first $30 package activated by leader ${currentUserId}`
//         : `Leader package ${purchaseType}: $${amount}`,

//       status: "completed",
//       date: now
//     });

//     transactionId = transaction._id;

//     subscription.transactionId = transaction._id;
//     await subscription.save();

//     // ==========================================
//     // 14. DISTRIBUTE PACKAGE COMMISSION
//     // ==========================================

//     commissionCredits = await distributePackageCommission(
//       targetUser,
//       amount,
//       subscription._id
//     );

//     // ==========================================
//     // 15. SUCCESS
//     // ==========================================

//     commissionCredits = [];
//     walletDebited = false;
//     packageSaved = false;
//     subscriptionId = null;
//     transactionId = null;

//     const freshWallet = await User.findOne({
//       userId: currentUserId
//     }).select("walletBalance").lean();

//     const finalWalletBalance = Number(
//       freshWallet?.walletBalance || 0
//     );

//     return res.status(200).json({
//       success: true,

//       message: isFreeFirstPackage
//         ? "First $30 package activated successfully without wallet deduction."
//         : `Package of $${amount} activated successfully. $30 minimum wallet reserve maintained.`,

//       freePackage: isFreeFirstPackage,

//       activationType: isSelfActivation
//         ? "SELF"
//         : isDirectReferral
//           ? "DIRECT_REFERRAL"
//           : "DOWNLINE",

//       package: {
//         subscriptionId: subscription._id,
//         userId: targetUserId,
//         packageAmount: amount,
//         purchaseType,
//         cycleNumber,
//         status: subscription.status
//       },

//       walletBalance: finalWalletBalance,

//       minimumReserve: LEADER_MINIMUM_RESERVE,

//       maximumSpendable: Math.max(
//         0,
//         finalWalletBalance - LEADER_MINIMUM_RESERVE
//       ),

//       transactionId: transaction._id
//     });

//   } catch (err) {
//     console.error("Leader Top-up Error:", err);

//     // ==========================================
//     // 16. ROLLBACK
//     // ==========================================

//     try {
//       if (commissionCredits.length) {
//         await rollbackPackageCommission(commissionCredits);
//       }

//       if (transactionId) {
//         await Transaction.deleteOne({
//           _id: transactionId
//         });
//       }

//       if (subscriptionId) {
//         await PackageSubscription.deleteOne({
//           _id: subscriptionId
//         });
//       }

//       if (packageSaved) {
//         await User.updateOne(
//           {
//             userId: targetUserId
//           },
//           {
//             $pull: {
//               packages: {
//                 amount,
//                 startDate: now,
//                 plan: "Global Auto-Pool"
//               }
//             }
//           }
//         );
//       }

//       if (walletDebited && currentUserId) {
//         await User.updateOne(
//           {
//             userId: currentUserId
//           },
//           {
//             $inc: {
//               walletBalance: amount
//             }
//           }
//         );
//       }

//     } catch (rollbackError) {
//       console.error(
//         "Leader top-up rollback error:",
//         rollbackError
//       );
//     }

//     if (!res.headersSent) {
//       return res.status(500).json({
//         success: false,
//         message: "Leader top-up failed. Please check wallet and package records."
//       });
//     }
//   }
// });

router.post('/promo-dummy-topup', authMiddleware, async (req, res) => {
  try {
    const { amount, transactionPassword } = req.body;
    const currentUser = await User.findOne({ userId: req.user.userId });

    // 1. Password Check
    if (!transactionPassword || transactionPassword.toLowerCase() !== currentUser.transactionPassword.toLowerCase()) {
      return res.status(403).json({ message: "Invalid transaction password" });
    }

    // 2. Indian Names List
  const dummyNames = [
    "Yashraj Trivedi", "Zoravar Bhatt", "Aarav Sharma", "Vivaan Verma", "Faizan Ansari",
    "Aditya Singh", "Imran Shaikh", "Arjun Patel", "Krishna Gupta", "Rohan Yadav",
    "Aftab Sayyed", "Rahul Mishra", "Amit Tiwari", "Nadeem Siddiqui", "Vikas Pandey",
    "Sandeep Dubey", "Mohit Choudhary", "Arman Pathan", "Nitin Jha", "Manish Joshi",
    "Deepak Mehta", "Ankit Shah", "Rakesh Agarwal", "Suresh Jain", "Sajid Baig",
    "Prakash Saxena", "Mukesh Srivastava", "Abhishek Chauhan", "Ravindra Thakur", "Pankaj Rathore",
    "Sameer Qureshi", "Dinesh Solanki", "Ashok Parmar", "Rajesh Soni", "Salman Mirza",
    "Sanjay Bansal", "Vivek Goyal", "Harsh Mahajan", "Tarun Arora", "Irfan Momin",
    "Varun Malhotra", "Rajat Khanna", "Gaurav Kapoor", "Naveen Anand", "Yash Bhatia",
    "Sohail Shaikh", "Sahil Ahuja", "Akash Nagpal", "Rituraj Sachdeva", "Shubham Oberoi",
    "Rishi Puri", "Ayaan Khan", "Dev Sehgal", "Ishaan Grover", "Kabir Talwar",
    "Laksh Kalra", "Dhruv Bedi", "Aryan Wadhwa", "Junaid Pathan", "Rudra Gulati",
    "Parth Batra", "Keshav Sethi", "Ujjwal Narang", "Pranav Chaturvedi", "Noman Qureshi",
    "Tushar Bhandari", "Nikhil Upadhyay", "Ayush Tripathi", "Bilal Khan", "Shivam Mishra",
    "Madhav Joshi", "Kartik Shukla", "Danish Khan", "Anurag Pandey", "Rohit Tiwari",
    "Hemant Sharma", "Aamir Shaikh", "Kunal Mehta", "Satyam Dwivedi", "Nawaz Pathan",
    "Alok Srivastava", "Neeraj Dixit", "Faisal Qureshi", "Ajay Kashyap", "Vijay Tyagi",
    "Shadab Ansari", "Uday Rawat", "Piyush Bisht", "Anmol Negi", "Rizwan Siddiqui",
    "Nakul Panwar", "Ritik Bhandari", "Chetan Bora", "Farhan Ansari", "Pradeep Kandpal",
    "Saurabh Karki", "Anand Reddy", "Kiran Rao", "Mahendra Naidu", "Hamza Pathan",
    "Raghav Kulkarni", "Zeeshan Khan", "Atharv Deshmukh", "Mohammad Arif", "Tejas Patil",
    "Furqan Ansari", "Niranjan Hegde", "Shariq Siddiqui", "Omkar Jadhav", "Noman Shaikh",
    "Shreyas Gokhale", "Aadil Pathan", "Prathamesh Sawant", "Sufiyan Qureshi", "Milind Deshpande",
    "Rauf Mirza", "Amol Chavan", "Taufeeq Momin", "Ajinkya Mane", "Yasin Sayyed",
    "Nilesh More", "Shahbaz Baig", "Swapnil Pawar", "Javed Khan", "Datta Salunkhe",
    "Arbaz Ansari", "Sagar Kadam", "Muzammil Shaikh", "Ruturaj Shinde", "Ayan Siddiqui",
    "Ninad Apte", "Rashid Pathan", "Aniruddha Ranade", "Junaid Qureshi", "Atharva Tambe",
    "Asad Mirza", "Shankar Bhat", "Faheem Momin", "Ravi Kulkarni", "Aqeel Sayyed",
    "Sachin Patil", "Nisar Baig", "Pravin Jadhav", "Aamir Khan", "Ganesh Hegde",
    "Shakib Ansari", "Satish Kamath", "Parvaiz Shaikh", "Venkatesh Iyer", "Arsalan Siddiqui",
    "Srinivas Rao", "Sohail Pathan", "Harikrishna Menon", "Mudassir Qureshi", "Arvind Nair",
    "Zubair Mirza", "Madhavan Pillai", "Azeem Momin", "Raghavan Acharya", "Shanawaz Sayyed",
    "Shankar Shenoy", "Fardeen Baig", "Karthik Raman", "Naved Khan", "Saravanan Krishnan",
    "Shariq Ansari", "Vignesh Subramanian", "Tanzeel Shaikh", "Prabhu Rajan", "Yameen Siddiqui",
    "Muthu Sundaram", "Adil Pathan", "Hari Narayanan", "Asif Qureshi", "Bala Subramanian",
    "Riyaz Mirza", "Joseph Dsouza", "Sajjad Momin", "Brian Fernandes", "Anees Sayyed",
    "Kevin Rodrigues", "Naeem Baig", "Melvin Pereira", "Fais Khan", "Joel Gonsalves",
    "Ahtesham Ansari", "Ryan Lobo", "Noman Shaikh", "Bikram Majumdar", "Rauf Siddiqui",
    "Anirban Banerjee", "Faizan Pathan", "Subhajit Chatterjee", "Talha Qureshi", "Souvik Mukherjee",
    "Shahid Mirza", "Arindam Bose", "Ruhan Momin", "Kaushik Dutta", "Aqib Sayyed",
    "Tanmoy Sen", "Salim Baig", "Lakhan Bhadoria", "Bhupendra Tomar", "Jagdish Prajapati",
    "Moinuddin Khan", "Narendra Lodhi", "Mahavir Gurjar", "Kailash Khatik", "Gajendra Dangi",
    "Rameez Akhtar", "Govind Kushwaha", "Mukund Purohit", "Ramlal Meena", "Vishal Rajput",
    "Brijesh Pathak", "Rakesh Khandelwal", "Yogesh Suryavanshi", "Shahrukh Qureshi", "Manoj Vaishnav",
    "Dheeraj Tanwar", "Lokesh Parihar", "Bharat Sisodiya", "Kamal Baghel", "Vinay Raghuvanshi",
    "Prem Chouhan", "Naresh Solanki", "Hemraj Jat", "Mukul Goswami", "Raghunath Mali",
    "Devesh Vyas", "Kishan Bairwa", "Mahesh Dadhich", "Rajendra Sharma", "Ghanshyam Teli",
    "Pawan Kachhwaha", "Dilip Barot", "Hariram Suthar", "Bhanwar Lal Jat", "Chandrakant Mahajan",
    "Pratap Rathod", "Shivraj Chandel", "Damodar Acharya", "Narottam Nayak", "Mahendra Behera",
    "Pradeep Mahapatra", "Ranjit Pradhan", "Subrat Mishra", "Bikash Sahu", "Tapan Nayak",
    "Jayanta Rout", "Basudev Panda", "Arif Hussain", "Shakil Ahmad", "Fahad Ansari",
    "Taufiq Shaikh", "Sarfaraz Khan", "Azeem Qadri", "Nadeem Akhtar", "Aamir Siddiqui",
    "Suhail Khan", "Firoz Alam", "Armaan Farooqui", "Junaid Alam", "Nawab Hussain",
    "Zaki Ansari", "Adnan Farooqui", "Shayan Khan", "Shadab Alam", "Ayaan Farooqui",
    "Rehan Akhtar", "Tanzeem Khan", "Furkan Qureshi", "Aatif Siddiqui", "Rizwan Alam",
    "Sufyan Khan", "Shariq Hussain", "Faheem Akhtar", "Aqdas Ansari", "Noman Farooqui",
    "Shavez Khan", "Sameer Alam", "Mubeen Qureshi", "Aslam Hussain", "Yasir Siddiqui",
    "Shadan Khan", "Zeeshan Alam", "Aariz Ansari", "Ahsan Farooqui", "Saif Khan",
    "Muzammil Alam", "Aadil Siddiqui", "Shan Qureshi", "Arham Khan", "Aatif Alam",
    "Furqan Siddiqui", "Rayan Ansari", "Imteyaz Khan", "Shahnawaz Qureshi", "Parvez Alam",
    "Naseem Akhtar", "Tariq Hussain", "Ritesh Choube", "Karan Rathi", "Shahid Usmani",
    "Mangesh Shirole", "Vikrant Nikam", "Aqeel Ahmed", "Sambhaji Gaikwad", "Nitin Borse",
    "Haroon Rashid", "Prakash Borse", "Aniket Dhumal", "Amanullah Khan", "Sudarshan Kale",
    "Rohit Ingle", "Sajid Usmani", "Dattatray Shirsat", "Madhukar Bhosale", "Nafees Ahmad",
    "Abhay Wankhede", "Shivendra Bundela", "Fahim Akram", "Ganesh Mhatre", "Vilas Thorat",
    "Shoaib Akhtar", "Nandkishor Chikte", "Umesh Dongre", "Rauf Ahmed", "Balkrishna Chitale",
    "Shubham Khairnar", "Naved Parveen", "Ravikant Sonkar", "Chandrashekhar Karande", "Zubair Ahmad",
    "Mohan Tembhurne", "Prashant Meshram", "Ahtesham Ali", "Girish Rane", "Tukaram Koli",
    "Riyazuddin Khan", "Babulal Sen", "Rupesh Netam", "Sakib Usmani", "Jagannath Mahato",
    "Tarachand Bhoi", "Waseem Akram", "Mithilesh Mandal", "Suresh Hazarika", "Junaid Ashraf",
    "Pritam Basumatary", "Keshab Kalita", "Arsalan Ahmed", "Bhaben Gogoi", "Manab Deka",
    "Noman Ashraf", "Dipankar Saikia", "Rituraj Borthakur", "Suhail Parveen", "Tirthankar Debnath",
    "Sanjib Kar", "Faiz Alam", "Prasenjit Debbarma", "Kaushik Tripura", "Shariq Ahmed",
    "Nilotpal Neog", "Utpal Bora", "Yameen Ashraf", "Debojit Nath", "Himadri Talukdar",
    "Arman Usmani", "Rakesh Karmakar", "Subhash Biswas", "Tanzeel Alam", "Bikramjit Deori",
    "Parag Medhi", "Ayaan Rashid", "Goutam Barman", "Sudip Sutradhar", "Mubeen Ahmed",
    "Kunal Lahiri", "Tapan Naskar", "Firoz Parveen", "Arup Bhowmik", "Jaydeep Rakshit",
    "Sufiyan Akram", "Nirmal Deb", "Rajat Malakar", "Asif Usmani", "Debashis Paul",
    "Prabir Shil", "Naseem Alam", "Anupam Saha", "Tapas Adhikary", "Rizwan Ahmed",
    "Biplab Dhar", "Santanu Koley", "Faizan Rashid", "Ujjwal Karfa", "Pranab Maiti",
    "Azeem Ashraf", "Soumen Jana", "Biswaroop De", "Mahipal Shekhawat", "Iqbal Nizami",
    "Devendra Poonia", "Samiullah Faridi", "Jagmohan Beniwal", "Shamim Raza", "Surendra Godara",
    "Aaquib Nadvi", "Hanuman Charan", "Nafees Rizvi", "Balveer Jakhar", "Shariq Warsi",
    "Ratan Bhakar", "Ayan Rizvi", "Khemraj Mirdha", "Furkan Nadvi", "Girdhari Mahla",
    "Rashid Warsi", "Bhanwar Puniya", "Talib Rizvi", "Lalit Saran", "Aasim Faridi",
    "Rohtash Dhaka", "Moin Warsi", "Vijendra Peelwa", "Suhail Rizvi", "Narpat Khichar",
    "Arbaz Nadvi", "Shyoji Ram Sihag", "Azeem Faridi", "Rajveer Dudi", "Faheem Warsi",
    "Mukesh Pachar", "Noman Rizvi", "Omveer Jakasaniya", "Aatif Nadvi", "Kuldeep Legha",
    "Tahir Faridi", "Himmatram Bhamu", "Aqib Warsi", "Dharmpal Burdak", "Javed Rizvi",
    "Brijlal Karwasra", "Aadil Nadvi", "Sumer Poonia", "Shahid Faridi", "Madan Makkasar",
    "Anas Warsi", "Ravindra Takhar", "Yusuf Rizvi", "Bhagirath Matoria", "Saad Nadvi",
    "Gopal Siyag", "Zayan Faridi", "Ramkumar Bhadu", "Naeem Warsi", "Shankar Joon",
    "Huzaifa Rizvi", "Bhanwarlal Bajiya", "Ayaan Nadvi", "Mahendra Saran", "Zubair Faridi",
    "Jagdish Gathala", "Fais Warsi", "Ramlal Kookna", "Sameer Rizvi", "Pukhraj Dular",
    "Arham Nadvi", "Kailash Tetarwal", "Muzammil Faridi", "Gajsingh Bhakar", "Rehan Warsi",
    "Tejpal Dhaka", "Aariz Rizvi", "Vikram Mirdha", "Shadab Nadvi", "Bhupsingh Poonia",
    "Rizwan Faridi", "Narendra Legha", "Danish Warsi", "Harphool Sihag", "Asif Rizvi",
    "Jitendra Godara", "Shan Nadvi", "Moolchand Jakhar", "Ahsan Faridi", "Suresh Beniwal",
    "Faizan Warsi", "Manphool Dudi", "Imran Rizvi", "Rajendra Burdak", "Sufyan Nadvi",
    "Hanuman Mahla", "Arsalan Faridi", "Mukhtyar Pachar", "Shahrukh Warsi", "Girdharilal Bajiya",
    "Fardeen Rizvi", "Omprakash Kookna", "Tanzeel Nadvi", "Bhoopendra Gathala", "Raghunandan Kharol",
    "Vardhan Bisen", "Yatendra Baghel", "Tribhuvan Markam", "Mustafa Hashmi", "Bhairav Kanwar",
    "Kuber Netam", "Dushyant Uikey", "Jeevan Tekam", "Arif Chishti", "Harendra Porte",
    "Bhupat Maravi", "Ramlakhan Dhurve", "Nakul Salam", "Gokul Mandavi", "Vishram Korram",
    "Aamir Noori", "Devcharan Kawasi", "Mithlesh Potai", "Narayan Atram", "Pratap Kumeti",
    "Kailash Nagvanshi", "Mahesh Uke", "Qasim Chishti", "Rajkumar Gedam", "Puran Meshram",
    "Tikaram Markole", "Satyendra Baghmare", "Dinesh Kawde", "Chhotelal Pusam", "Shivprasad Naitam",
    "Sajjad Hashmi", "Gajraj Sidar", "Bhanu Pratap Sonwani", "Ramesh Neti", "Devvrat Kunjam",
    "Harinarayan Dhurwe", "Laxmikant Uikey", "Nandlal Atram", "Bhimsen Kawasi", "Damodar Kumre",
    "Zain Noori", "Shivkumar Potavi", "Premsingh Markam", "Ganesh Poyam", "Ramlal Kunjam",
    "Chandrakant Salam", "Bhaskar Marai", "Dharamlal Uike", "Kishore Pusam", "Ayaan Hashmi",
    "Rafi Chishti", "Shayan Noori", "Faiz Hashmi", "Asrar Chishti", "Talha Noori",
    "Noman Hashmi", "Reyan Chishti", "Sufyan Noori", "Zeeshan Hashmi", "Yameen Chishti",
    "Aqeel Noori", "Junaid Hashmi", "Ruhan Chishti", "Ahsan Noori", "Arham Hashmi",
    "Saif Chishti", "Aatif Noori", "Mubeen Hashmi", "Shadman Chishti", "Naeem Noori",
    "Arsalan Hashmi", "Adil Chishti", "Faizan Noori", "Tanzeel Hashmi", "Furqan Chishti",
    "Shariq Noori", "Aariz Hashmi", "Rizwan Chishti", "Hamza Noori", "Parvez Hashmi",
    "Yusuf Chishti", "Naved Noori", "Azeem Hashmi", "Shahid Chishti", "Sohail Noori",
    "Imteyaz Hashmi", "Aman Chishti", "Waseem Noori", "Fahad Chishti", "Shahrukh Noori",
    "Asif Hashmi", "Rituraj Kapse", "Manvendra Jhala", "Dharamveer Kataria", "Nikhilesh Dongardive",
    "Pradyumn Chandel", "Lokendra Hada", "Yograj Devda", "Shivraj Kachhi", "Bhavesh Dholakia",
    "Anurag Kapse", "Hemraj Baria", "Tushar Vasava", "Chetan Gamit", "Jignesh Rabari",
    "Mahipal Charan", "Devashish Munda", "Rakesh Tanti", "Prabhat Oraon", "Niraj Hansda",
    "Kamal Hojam", "Mubashir Kazmi", "Aadil Naqvi", "Rameez Bukhari", "Arbaz Kazmi",
    "Sarmad Naqvi", "Huzefa Bukhari", "Faheem Kazmi", "Taha Naqvi", "Aarish Bukhari",
    "Moin Kazmi", "Rudransh Katoch", "Nakul Jamwal", "Yashwant Dogra", "Praveen Thapa",
    "Dheerendra Rawal", "Mahesh Paneru", "Rajat Bisht", "Sudarshan Lohani", "Pankaj Fartyal",
    "Vinod Karki", "Shahnawaz Kazmi", "Rehmat Naqvi", "Nabeel Bukhari", "Ayaan Kazmi",
    "Sufiyan Naqvi", "Zayan Bukhari", "Mudassir Kazmi", "Rayyan Naqvi", "Arham Bukhari",
    "Talib Kazmi", "Harshad Zala", "Mukund Vekariya", "Nitin Korat", "Bharat Makwana",
    "Vipul Kathiriya", "Jaydev Savaliya", "Ketan Mangukiya", "Mitesh Donga", "Paresh Sorathiya",
    "Ravindra Vachhani", "Arshed Naqvi", "Ahtesham Bukhari", "Sajjad Kazmi", "Tanzeem Naqvi",
    "Noman Bukhari", "Fardeen Kazmi", "Yameer Naqvi", "Huzaifa Bukhari", "Shayaan Kazmi",
    "Ruhan Naqvi", "Aniket Bhalerao", "Sachindra Gawande", "Rohidas Khobragade", "Mangesh Atram",
    "Prakash Madavi", "Nandkishor Gedam", "Sopan Meshram", "Ganpat Uikey", "Ravikant Pusam",
    "Shivkumar Korram", "Aqdas Bukhari", "Jibran Kazmi", "Sameeh Naqvi", "Ayan Bukhari",
    "Faiyaz Kazmi", "Ariz Naqvi", "Naeem Bukhari", "Rafe Kazmi", "Tameem Naqvi",
    "Zubyan Bukhari", "Dattatray Ingole", "Balkrishna Waghmare", "Gajanan Lande", "Sanjay Kakde",
    "Vilas Nagrale", "Madhukar Kharat", "Pandurang Shingade", "Eknath Dhengre", "Ashok Bopche",
    "Namdeo Wankhade", "Satyajeet Mohite", "Raviraj Nalawade", "Pruthviraj Shirke", "Shailendra Chavan",
    "Abhijit Barge", "Tanmay Jagtap", "Vaibhav Khade", "Nilesh Ghorpade", "Ruturaj Mohol",
    "Sanket Dabhade", "Mujtaba Rizwan", "Shayan Qadri", "Hammad Firdausi", "Armaan Nizari",
    "Zarar Husaini", "Areeb Madani", "Daniyal Faruqi", "Uzair Abbasi", "Sahil Rizvi",
    "Basit Kashmiri", "Pranay Kshirsagar", "Anand Bawane", "Tejendra Bhoyar", "Rameshwar Dhote",
    "Yuvraj Khandekar", "Rohidas Futane", "Sharad Bisenkar", "Mahadev Tidke", "Vikasrao Wagh",
    "Ganeshrao Katre", "Ibrahim Nizami", "Ammar Firdausi", "Mahir Qadri", "Zayan Husaini",
    "Rayan Abbasi", "Shaheer Faruqi", "Afnan Madani", "Taha Rizwan", "Eesa Kashmiri",
    "Zubair Nizari", "Siddhesh Surve", "Akshay Dalvi", "Omraj Palav", "Shubhransh Naik",
    "Nikhil Rautela", "Parag Bhagat", "Mohan Kene", "Vivek Mestri", "Suhas Tandel",
    "Prasad Parab", "Sarmad Abbasi", "Ramees Husaini", "Aariz Faruqi", "Junaid Nizami",
    "Haseeb Qadri", "Arsham Rizwan", "Tameem Firdausi", "Aahil Madani", "Zavian Kashmiri",
    "Jaspreet Dhillon", "Ashutosh Mishra", "Ravi Teja Reddy", "Bhavesh Desai", "Sunil Hembrom",
    "Pradeep Narayanan", "Sukhdeep Grewal", "Rohit Pandey", "Nagarjuna Chowdary", "Kalpesh Trivedi",
    "Ajay Tudu", "Senthil Kumar", "Amritpal Sidhu", "Shivam Tripathi", "Harsha Varma",
    "Mitesh Joshi", "Mahesh Murmu", "Balasubramanian Pillai", "Navjot Randhawa", "Aditya Awasthi",
    "Sai Charan Goud", "Paresh Bhatt", "Dilip Baskey", "Arunachalam Nair", "Parminder Pannu",
    "Satyam Chaubey", "Kiran Kumar Reddy", "Nirav Vyas", "Ramesh Hansda", "Sivakumar Swaminathan",
    "Gagandeep Cheema", "Umesh Pathak", "Raghavendra Yadav", "Jayesh Amin", "Birsa Toppo",
    "Thangaraj Srinivasan", "Kulwinder Sekhon", "Prashant Dixit", "Lokesh Babu", "Chirag Panchal",
    "Anil Kisku", "Ravichandran Mahadevan", "Hardeep Virk", "Abhinav Bajpai", "Madhusudhan Rao",
    "Hemal Modi", "Sanjay Lakra", "Suresh Balan", "Amandeep Toor", "Deepak Tiwari",
    "Krishna Murthy", "Ketan Gandhi", "Vinod Kerketta", "Murugan Rajan", "Rajwinder Mann",
    "Nitesh Shukla", "Manoj Reddy", "Vipul Dave", "Arvind Minz", "Selvaraj Ganesan",
    "Jatinder Chahal", "Akhilesh Upadhyay", "Praveen Naidu", "Hitesh Parekh", "Raju Oraon",
    "Periyasamy Kannan", "Gurpreet Bajwa", "Rajat Srivastava", "Anand Raju", "Nakul Patel",
    "Shankar Tirkey", "Elango Venkataraman", "Sandeep Dhaliwal", "Vikas Pande", "Tarun Chowdhury",
    "Rutvik Solanki", "Mukesh Barla", "Kumaravel Arumugam", "Harjit Bains", "Piyush Tandon",
    "Chandra Sekhar Reddy", "Yash Bhavsar", "Ajit Kujur", "Arulmozhi Natarajan", "Dineshvel Muthukrishnan",
    "Jegadeesh Perumal", "Kumaran Thirumalai", "Madhan Velmurugan", "Prabhakaran Annamalai", "Yuvaraj Chockalingam",
    "Boopathi Palanisamy", "Manikandan Alagappan", "Sathishkumar Dhanapal", "Tejas Bhogayata", "Maulik Kansara",
    "Viral Chokshi", "Ruturaj Vaghasiya", "Krunal Zaveri", "Devang Majmudar", "Nisarg Jani",
    "Parthiv Kothari", "Harit Bhayani", "Meet Sanghvi", "Pavan Kalyan Guntur", "Sandeep Penmetsa",
    "Charan Veeramachaneni", "Lokesh Muppala", "Nikhil Velagapudi", "Tarak Kancherla", "Vamshi Katragadda",
    "Bhargav Pasupuleti", "Rakesh Adusumilli", "Phanindra Yarlagadda", "Jaskaran Chhina", "Lovepreet Deol",
    "Ranjodh Boparai", "Satnam Aulakh", "Gurkirat Samra", "Mandeep Basra", "Dilraj Heer",
    "Harjot Sohal", "Balraj Tiwana", "Inderpal Atwal", "Shubhendu Rastogi", "Naman Saxena",
    "Pratyush Nigam", "Anshul Agarwal", "Devendra Bhadouria", "Raghvendra Gautam", "Pushpendra Tomar",
    "Shailendra Chaubey", "Mayank Katiyar", "Vivekanand Purohit", "Sukhram Kandulna", "Babulal Purty",
    "Prakash Bodra", "Ramesh Pingua", "Nirmal Gagrai", "Ajay Surin", "Mangal Kandir",
    "Lukas Xalxo", "Mahadev Puran", "Doman Soy", "Aravindhan Chelladurai", "Muthuvel Pandiarajan",
    "Sarvesh Vora", "Dhruvin Rabari", "Jagadeesh Bommireddy", "Mahesh Kurella", "Amanpreet Bhullar",
    "Jatinder Sangha", "Pranjal Srivastava", "Ritesh Chitransh", "Karthirajan Somasundaram", "Senthooran Rajasekar",
    "Bhavin Lad", "Yatin Virani", "Sai Prudhvi Nalluri", "Chaitanya Mandava", "Sai Krishna Darsi",
    "Raghvendra Tandon", "Ajit Kujur", "Hemal Borad", "Faheem Ansari", "Subrat Pattnaik",
    "Ankan Ghosh", "Selvarasu Murugan", "Harmeet Sandha", "Rayan Qureshi", "Naveen Velagapudi",
    "Mayur Chaubey", "Roshan Kisku", "Kalpesh Kanani", "Asif Usmani", "Prasanta Lenka",
    "Sourav Mitra", "Velraj Chidambaram", "Rajwinder Johal", "Aadil Khan", "Phani Kalluri",
    "Vivek Srivastava", "Sanjay Baskey", "Yash Virani", "Sameer Akhtar", "Debajyoti Swain",
    "Agnivo Pal", "Karunanidhi Selvaraj", "Gurman Brar", "Fardeen Qureshi", "Praneel Veeramachaneni",
    "Anmol Pandey", "Kailash Xalxo", "Bhavin Makwana", "Rizwan Farooqui", "Prabhat Moharana",
    "Arka Nandi", "Muthuselvan Rajan", "Harjit Pannu", "Aamir Siddiqui", "Sai Karthik Kurella",
    "Rohit Awasthi", "Prakash Soy", "Nirav Ladani", "Shahid Ansari", "Rabin Pradhan", "Sapta"
];

    const randomNameIndex = Math.floor(Math.random() * dummyNames.length);
    const generatedName = dummyNames[randomNameIndex];
    const generatedId = Math.floor(1000000 + Math.random() * 9000000); 

    // 3. FakeUser Table mein add karo (Taaki Global List me dikhe)
    const FakeUser = require('../models/FakeUser');
    await FakeUser.create({
        userId: generatedId,
        name: generatedName,
        package: 30,
        country: "India",
        date: new Date() 
    });

    // =========================================================================
    // 🚀 NEW: GLOBAL TEAM GROWTH LOGIC (Jaise normal topup aur cron me hota hai)
    // =========================================================================
    const activeUsers = await User.find({ isToppedUp: true }).select('_id globalTeamCount directCount');
    const bulkOps = [];

    for (const user of activeUsers) {
        const team = user.globalTeamCount || 0;
        const directs = user.directCount || 0;
        
        let isLocked = false;
        
        // Locking conditions (Same as your cron logic)
        if (team === 2360 && directs < 6) isLocked = true;
        else if (team === 4360 && directs < 8) isLocked = true;
        else if (team === 7360 && directs < 10) isLocked = true;
        else if (team === 11360 && directs < 12) isLocked = true;
        else if (team === 16360 && directs < 14) isLocked = true;
        else if (team === 23860 && directs < 16) isLocked = true;
        else if (team === 33860 && directs < 18) isLocked = true;

        if (!isLocked) {
            bulkOps.push({
                updateOne: {
                    filter: { _id: user._id },
                    update: { $inc: { globalTeamCount: 1 } } // ✅ Sab eligible users ki team 1 se badha di
                }
            });
        }
    }

    if (bulkOps.length > 0) {
        await User.bulkWrite(bulkOps);
    }
    // =========================================================================

    // =========================================================================
    // 🚀 NEW: TOTAL COMMUNITY COUNT UPDATE (SystemStat)
    // Ye dashboard par total users ka count badhayega
    // =========================================================================
    const SystemStat = require('../models/SystemStat');
    await SystemStat.findOneAndUpdate(
        {}, 
        { $inc: { globalFakeCount: 1 } }, // Total community / Fake count ko +1 kar dega
        { upsert: true, returnDocument: 'after' }
    );
    // 4. Record Dummy Transaction (For Admin History)
    const Transaction = require('../models/Transaction'); 
    await Transaction.create({
      userId: generatedId,
      amount: Number(amount),
      type: "promo", 
      fromUserId: currentUser.userId,
      toUserId: generatedId,
      status: "success",
      description: `Promo showcase generated for Fake ID ${generatedId}`,
      date: new Date()
    });

    // 5. Success Response
    res.json({ 
        success: true, 
        generatedId: generatedId, 
        name: generatedName 
    });

  } catch (err) {
    console.error("Promo Showcase Error:", err);
    res.status(500).json({ message: "Server error during promo topup: " + err.message });
  }
});




 // Downline Team Business Details
router.get("/binary-summary/:userId", authMiddleware, async (req, res) => {
    try {
      if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: "Access denied" });
}
    const user = await User.findOne({ userId: Number(req.params.userId) });
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const strong = user.strongLegBusiness || 0;
    const weak   = user.weakLegBusiness || 0;

    const totalMatching = Math.min(strong, weak);
    const carryForward  = Math.abs(strong - weak);

    res.json({
      strongLegBusiness: strong,
      weakLegBusiness: weak,
      totalMatching,
      carryForward,

      // 🔷 current unreleased / available binary
      binaryIncome: user.binaryIncome || 0,

      // 🔥 VERY IMPORTANT FOR UI (eligibility)
      hasWithdrawn100: user.hasWithdrawn100 === true,

      // 🔥 optional (agar future me total released track karna ho)
      totalEarnedSoFar: user.totalBinaryEarned || user.binaryIncome || 0,
    });
  } catch (err) {
    console.error("Binary summary error:", err);
    res.status(500).json({ message: "Server error" });
  }
});



// router.get('/global-team-count/:userId', async (req, res) => {
  router.get('/global-team-count/:userId', authMiddleware, async (req, res) => {
  try {
    if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: 'Access denied' });
}
    // System me total users
    const users = await User.find({}, { userId: 1, _id: 0 }).lean();
    const count = users.length;

    res.json({ count });
  } catch (err) {
    console.error('Error fetching global team count:', err);
    res.status(500).json({ message: 'Failed to a fetch global team count' });
  }
});


// Get User Profile Route
router.get("/profile", authMiddleware, async (req, res) => {
  try {
    // User ko fetch karo
    // const user = await User.findOne({ userId: req.user.userId }).lean();
    const user = await User.findOne({ userId: req.user.userId })
  .select('-password -transactionPassword -resetToken -editProfileOtp -editProfileOtpExpiry -profileEditAccessExpiry -__v')
  .lean();
    if (!user) return res.status(404).json({ message: "User not found" });

    // =========================================================
    // 🔥 LEVEL-WISE ACTIVE TEAM CALCULATION
    // =========================================================
    const allUsersForTeam = await User.find({}, 'userId sponsorId isToppedUp').lean();
    const directMap = new Map();
    
    // Parent-Child tree map banaya
    for (let u of allUsersForTeam) {
        if (u.sponsorId) {
            if (!directMap.has(u.sponsorId)) directMap.set(u.sponsorId, []);
            directMap.get(u.sponsorId).push(u);
        }
    }

    let currentLevelUsers = directMap.get(user.userId) || [];
    let levelActiveCounts = {};

    // 12 Levels tak active users count karna
    for (let depth = 1; depth <= 12; depth++) {
        let activeCount = 0;
        let nextLevelUsers = [];
        
        for (let u of currentLevelUsers) {
            if (u.isToppedUp) activeCount++; // Sirf active (topped up) user count honge
            const children = directMap.get(u.userId) || [];
            nextLevelUsers.push(...children);
        }
        
        levelActiveCounts[depth] = activeCount;
        currentLevelUsers = nextLevelUsers;
    }

    // User object me yeh naya data inject kar diya
    user.levelActiveCounts = levelActiveCounts;

    // Response bhej diya
    res.json({ success: true, user });

  } catch (err) {
    console.error("Profile Error:", err);
    res.status(500).json({ message: "Server error processing profile." });
  }
});



// GET Downline Business
// 🚀 UPDATED (SUPER FAST): Downline Business Route
router.get("/downline-business/:userId", authMiddleware, async (req, res) => {
    try {
      if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: "Access denied" });
}
    const userId = Number(req.params.userId);

    // 1. Find main user
    const user = await User.findOne({ userId });
    if (!user) return res.status(404).json({ message: "User not found" });

    // 2. Sirf 1 DB call mein saari downline team nikal lo (GraphLookup)
    const teamResult = await User.aggregate([
      { $match: { userId: userId } },
      {
        $graphLookup: {
          from: "users",
          startWith: "$userId",
          connectFromField: "userId",
          connectToField: "sponsorId",
          as: "downline",
          maxDepth: 15, // 15 level deep tak ki team fetch karega
          depthField: "level"
        }
      }
    ]);

    // Agar downline nahi hai, toh empty data bhej do
    if (!teamResult || teamResult.length === 0 || !teamResult[0].downline) {
      return res.json({
        totalTopup: 0,
        totalWithdrawal: 0,
        totalBusiness: 0,
        totalTeamCount: 0,
        directCount: 0,
        indirectCount: 0,
        team: []
      });
    }

    const rawTeam = teamResult[0].downline;
    // Saare downline users ki ID ek array mein nikal lo
    const downlineUserIds = rawTeam.map(u => u.userId);

    // 3. Poori team ki transactions sirf 1 DB call mein nikal lo (Yahan loop khatam ho gaya!)
    const allTransactions = await Transaction.find({
      userId: { $in: downlineUserIds },
      type: { $in: ["topup", "withdrawal"] }
    }).lean().sort({ date: -1 });

    // 4. Transactions ko fast processing ke liye Map (Dictionary) mein daal lo
    const txMap = {};
    allTransactions.forEach(t => {
      if (!txMap[t.userId]) txMap[t.userId] = [];
      
      // Amount format fix
      let amt = t.amount;
      if (amt && typeof amt === "object") {
        amt = parseFloat(amt.toString());
      } else {
        amt = Number(amt || 0);
      }

      txMap[t.userId].push({
        type: t.type,
        amount: amt,
        date: t.date
      });
    });

    // 5. Final Calculations
    let totalSystemTopup = 0;
    let totalSystemWithdrawal = 0;
    let totalSystemBusiness = 0;
    let directCount = 0;
    let indirectCount = 0;

    const formattedTeam = rawTeam.map((u, idx) => {
      const actualLevel = (u.level || 0) + 1; // GraphLookup 0 se start karta hai
      
      if (actualLevel === 1) directCount++;
      else indirectCount++;

      const userTxs = txMap[u.userId] || [];
      
      let totalTopup = 0;
      let totalWithdrawal = 0;
      let totalBusiness = 0;

      userTxs.forEach(t => {
        if (t.type === "topup") totalTopup += t.amount;
        if (t.type === "withdrawal") totalWithdrawal += t.amount;
        totalBusiness += t.amount;
      });

      totalSystemTopup += totalTopup;
      totalSystemWithdrawal += totalWithdrawal;
      totalSystemBusiness += totalBusiness;

      return {
        userId: u.userId,
        name: u.name || "N/A",
        level: actualLevel,
        totalTopup,
        totalWithdrawal,
        totalBusiness,
        transactions: userTxs
      };
    });

    // Level ke hisaab se sort karo (Directs pehle aayenge)
    formattedTeam.sort((a, b) => a.level - b.level);

    // Frontend ke hisaab se srNo add karo
    const finalTeam = formattedTeam.map((u, idx) => ({
      srNo: idx + 1,
      ...u
    }));

    // 6. Return response
    res.json({
      totalTopup: totalSystemTopup,
      totalWithdrawal: totalSystemWithdrawal,
      totalBusiness: totalSystemBusiness,
      totalTeamCount: finalTeam.length,
      directCount,
      indirectCount,
      team: finalTeam
    });

  } catch (err) {
    console.error("Error fetching downline business:", err);
    res.status(500).json({ message: "Server error" });
  }
});




  


// routes/user.js
// ✅ UPDATED: Sponsor Name Fetch (Dono tables check karega)
// router.get('/sponsor-name/:id', async (req, res) => {
//   try {
//     const id = Number(req.params.id);

//     // 1. Pehle 'User' (Real) collection mein dhoondo
//     // Sirf 'name' select kar rahe hain taaki query fast ho
//     let sponsor = await User.findOne({ userId: id }).select('name');

//     // 2. 🔥 Agar Real mein nahi mila, toh 'FakeUser' table mein check karo
//     if (!sponsor) {
//       // Ensure karna ki FakeUser model upar require/import kiya hua hai
//       if (typeof FakeUser !== 'undefined') {
//         sponsor = await FakeUser.findOne({ userId: id }).select('name');
//       } else if (typeof DummyUser !== 'undefined') {
//         // Fallback agar galti se purana model use ho raha ho
//         sponsor = await DummyUser.findOne({ userId: id }).select('name');
//       }
//     }

//     // 3. Agar dono jagah nahi mila toh 404
//     if (!sponsor) {
//       return res.status(404).json({ message: 'Sponsor not found' });
//     }

//     // 4. Sirf naam bhej do (Frontend isi ka intezaar kar raha hai)
//     res.json({ name: sponsor.name });

//   } catch (err) {
//     console.error("Sponsor Name Fetch Error:", err);
//     res.status(500).json({ message: 'Server error' });
//   }
// });



router.get('/sponsor-name/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        message: 'Invalid Sponsor ID'
      });
    }

    // 1. Pehle Real User collection mein search
    let sponsor = await User.findOne({
      userId: id
    }).select('name');

    // 2. Agar Real User mein nahi mila, FakeUser mein check
    if (!sponsor) {
      if (typeof FakeUser !== 'undefined') {
        sponsor = await FakeUser.findOne({
          userId: id
        }).select('name');
      } else if (typeof DummyUser !== 'undefined') {
        sponsor = await DummyUser.findOne({
          userId: id
        }).select('name');
      }
    }

    // 3. Agar FakeUser mein bhi nahi mila,
    // DummyTransaction collection mein generatedId check
    if (!sponsor) {
      const DummyTransaction = require(
        '../models/DummyTransaction'
      );

      const dummySponsor = await DummyTransaction.findOne({
        generatedId: id,
        type: 'Withdrawal',
        displayName: {
          $exists: true,
          $ne: ''
        }
      })
      .sort({ createdAt: -1 })
      .select('generatedId displayName');

      if (dummySponsor) {
        sponsor = {
          userId: dummySponsor.generatedId,
          name: dummySponsor.displayName
        };
      }
    }

    // 4. Kisi bhi collection mein nahi mila
    if (!sponsor) {
      return res.status(404).json({
        message: 'Sponsor not found'
      });
    }

    // 5. Frontend ko name aur ID return
    return res.json({
      success: true,
      valid: true,
      userId: sponsor.userId || id,
      name: sponsor.name
    });

  } catch (err) {
    console.error('Sponsor Name Fetch Error:', err);

    return res.status(500).json({
      message: 'Server error'
    });
  }
});

// ==========================================
// ✅ GET REWARD PROGRESS STATS API
// ==========================================
// ==========================================
// ✅ FAST: GET REWARD PROGRESS STATS API
// ==========================================
router.get('/reward-stats/:userId', authMiddleware, async (req, res) => {
    try {
      if (Number(req.params.userId) !== Number(req.user.userId)) {
  return res.status(403).json({ message: "Access denied" });
}
    const userId = Number(req.params.userId);
    const user = await User.findOne({ userId });
    
    if (!user) return res.status(404).json({ message: "User not found" });

    // 🔥 FASTER WAY: Ek single database call se saari team nikal lo
    const result = await User.aggregate([
      { $match: { userId: userId } },
      {
        $graphLookup: {
          from: "users",
          startWith: "$userId",
          connectFromField: "userId",
          connectToField: "sponsorId",
          as: "fullTeam",
          maxDepth: 15,
          depthField: "level" // direct = level 0, indirect = level 1+
        }
      }
    ]);

    let teamSize30 = 0;
    let teamSize60 = 0;
    let teamSize120 = 0;
    let directs = [];

    // Memory (RAM) mein fast counting
    if (result.length > 0 && result[0].fullTeam) {
       const fullTeam = result[0].fullTeam;
       
       for (const member of fullTeam) {
           // Level 0 ka matlab Direct Member hai
           if (member.level === 0) {
               directs.push(member);
           } 
           // Level > 0 ka matlab Downline Team (indirects) hai
           else {
               const amt = member.topUpAmount || 0;
               if (amt >= 30) teamSize30++;
               if (amt >= 60) teamSize60++;
               if (amt >= 120) teamSize120++;
           }
       }
    }

    res.json({
      success: true,
      ownTopUpAmount: user.topUpAmount || 0,
      currentRanks: {
        managerRank: user.managerRank || 0,
        seniorManagerRank: user.seniorManagerRank || 0,
        executiveManagerRank: user.executiveManagerRank || 0
      },
      teamSizes: {
        30: teamSize30,
        60: teamSize60,
        120: teamSize120
      },
      directs: directs.map(d => ({
        topUpAmount: d.topUpAmount || 0,
        managerRank: d.managerRank || 0,
        seniorManagerRank: d.seniorManagerRank || 0,
        executiveManagerRank: d.executiveManagerRank || 0
      }))
    });

  } catch (err) {
    console.error("Reward Stats Error:", err);
    res.status(500).json({ message: "Server error fetching reward stats" });
  }
});
 
// ---------------------------
 

 


// ✅ UPDATED GET ROUTE: Supports both Real and Dummy Users
// Is file ke top par 'bot' import hona chahiye (jahan aapne bot setup kiya hai)
// const { bot } = require('../utils/telegramBot'); 

const mongoose = require('mongoose');
const sanitizeUser = require('../utils/sanitizeUser');

// router.get('/:userId', authMiddleware, async (req, res) => {
//   try {
//     const rawUserId = req.params.userId;
//     const loggedInUserId = Number(req.user.userId);

//     // 🛡️ 1. Validation
//     if (!rawUserId || rawUserId === "undefined") {
//       return res.status(400).json({ success: false, message: 'User ID is missing' });
//     }

//     let query = {};
//     let targetUserId = null;
    
//     // 💡 2. Smart Detection
//     if (mongoose.Types.ObjectId.isValid(rawUserId) && rawUserId.length === 24) {
//       query = { _id: rawUserId };
//     } else if (!isNaN(Number(rawUserId))) {
//       targetUserId = Number(rawUserId);
//       query = { userId: targetUserId };
//     } else {
//       return res.status(400).json({ success: false, message: 'Invalid ID format' });
//     }

  

//     // 3. Search Real User
//     // let user = await User.findOne(query).select('-password -transactionPassword -resetToken -__v');
//    let user = await User.findOne(query).select(
//   '-password -transactionPassword -resetToken -editProfileOtp -editProfileOtpExpiry -profileEditAccessExpiry -__v'
// );
//     let isFake = false;
    
//     // 🔥 4. Search Fake User if Real not found
//     if (!user) {
//         const FakeUser = require('../models/FakeUser');
//         user = await FakeUser.findOne(query).select('-__v');
        
//         if (!user && typeof DummyUser !== 'undefined') {
//             user = await DummyUser.findOne(query).select('-__v');
//         }

//         if (user) {
//             isFake = true;
//             user = user.toObject ? user.toObject() : user;
//             if (user.isToppedUp && (!user.packages || user.packages.length === 0)) {
//                 user.packages = [{ amount: user.topUpAmount || 30 }];
//             }
//         }
//     }

//     if (!user) return res.status(404).json({ success: false, message: 'User not found' });

 

//     // 🏆 5. Sync Logic
//     if (!isFake && user.totalRewardIncome === 0 && user.rewardIncome > 0) {
//         user.totalRewardIncome = user.rewardIncome;
//         await user.save();
//     }

//     // 🔥 Mongoose Document ko Plain Object me convert karna zaroori hai taaki naya data inject ho sake
//     user = user.toObject ? user.toObject() : user;

//     // =========================================================
//     // 🔥 5.5: LEVEL-WISE ACTIVE TEAM CALCULATION YAHAN AAYEGA
//     // =========================================================
//     const allUsersForTeam = await User.find({}, 'userId sponsorId isToppedUp').lean();
//     const directMap = new Map();
    
//     for (let u of allUsersForTeam) {
//         if (u.sponsorId) {
//             if (!directMap.has(u.sponsorId)) directMap.set(u.sponsorId, []);
//             directMap.get(u.sponsorId).push(u);
//         }
//     }

//     let currentLevelUsers = directMap.get(user.userId) || [];
//     let levelActiveCounts = {};

//     for (let depth = 1; depth <= 12; depth++) {
//         let activeCount = 0;
//         let nextLevelUsers = [];
        
//         for (let u of currentLevelUsers) {
//             if (u.isToppedUp) activeCount++; // Sirf ID Topped Up wale count honge
//             const children = directMap.get(u.userId) || [];
//             nextLevelUsers.push(...children);
//         }
        
//         levelActiveCounts[depth] = activeCount; // Inject mapping { 1: 5, 2: 10, ... }
//         currentLevelUsers = nextLevelUsers;
//     }

//     // Calculate kiye gaye data ko user object me assign kar do
//     user.levelActiveCounts = levelActiveCounts;
//     // =========================================================

//     // Dashboard UI ke liye Real aur Fake users count (Optional, but UI me set hota hai)
//     const totalRealUsers = await User.countDocuments({ isFake: { $ne: true } }).catch(() => 0);

//     // 💰 6. Response
//     res.json({ 
//         success: true,
//         user: user, 
//         totalRealUsers: totalRealUsers, // Dashboard ko ye chahiye total system users show karne ke liye
//         income: {
//             totalDirectIncome: user.totalDirectIncome || user.directIncome || 0,
            
//             // 🔥 FIX: Yahan user.totalLevelIncome add kar diya hai
//             totalLevelIncome: user.totalLevelIncome || user.levelIncome || 0, 
            
//             totalRewardIncome: user.totalRewardIncome || user.rewardIncome || 0,
            
//             // 🔥 FIX: Total income mein bhi totalLevelIncome add kar diya
//             totalIncome: (user.totalDirectIncome || 0) + (user.totalLevelIncome || user.levelIncome || 0) + (user.totalRewardIncome || 0)
//         }
//     });

//   } catch (err) {
//     console.error("Error fetching user profile:", err.message);
//     res.status(500).json({ success: false, message: 'Server error' });
//   }
// });


// ---------------------------
// 2. UPDATE PROFILE ROUTE - 🔥 SECURED
// ---------------------------



// router.get('/:userId', authMiddleware, async (req, res) => {
//   try {
//     const rawUserId = req.params.userId;
//     const loggedInUserId = Number(req.user.userId);

//     // 🛡️ 1. Validation
//     if (!rawUserId || rawUserId === "undefined") {
//       return res.status(400).json({
//         success: false,
//         message: 'User ID is missing'
//       });
//     }

//     let query = {};
//     let targetUserId = null;

//     // 💡 2. Smart Detection
//     if (
//       mongoose.Types.ObjectId.isValid(rawUserId) &&
//       rawUserId.length === 24
//     ) {
//       query = { _id: rawUserId };
//     } else if (!isNaN(Number(rawUserId))) {
//       targetUserId = Number(rawUserId);
//       query = { userId: targetUserId };
//     } else {
//       return res.status(400).json({
//         success: false,
//         message: 'Invalid ID format'
//       });
//     }

//     // 3. Search Real User
//     let user = await User.findOne(query).select(
//       '-password -transactionPassword -resetToken -editProfileOtp -editProfileOtpExpiry -profileEditAccessExpiry -__v'
//     );

//     let isFake = false;

//     // 🔥 4. Search Fake User if Real not found
//     if (!user) {
//       const FakeUser = require('../models/FakeUser');

//       user = await FakeUser.findOne(query).select('-__v');

//       if (!user && typeof DummyUser !== 'undefined') {
//         user = await DummyUser.findOne(query).select('-__v');
//       }

//       if (user) {
//         isFake = true;
//         user = user.toObject ? user.toObject() : user;

//         if (
//           user.isToppedUp &&
//           (!user.packages || user.packages.length === 0)
//         ) {
//           user.packages = [{ amount: user.topUpAmount || 30 }];
//         }
//       }
//     }

//     if (!user) {
//       return res.status(404).json({
//         success: false,
//         message: 'User not found'
//       });
//     }

//     // 🏆 5. Sync Logic
//     if (
//       !isFake &&
//       user.totalRewardIncome === 0 &&
//       user.rewardIncome > 0
//     ) {
//       user.totalRewardIncome = user.rewardIncome;
//       await user.save();
//     }

//     // 🔥 Convert Mongoose Document to Plain Object
//     user = user.toObject ? user.toObject() : user;

//     // =========================================================
//     // 🔥 $30 RETOPUP ELIGIBILITY
//     // Only ACTIVE $30 subscription required
//     // No Stage 5 / Stage 6 condition
//     // =========================================================

//     let retopupEligible30 = false;
//     let retopupSubscriptionId = null;

//     if (!isFake && user.userId) {
//       const original30Subscription =
//         await PackageSubscription.findOne({
//           userId: Number(user.userId),
//           packageAmount: 30,
//           status: "ACTIVE"
//         })
//           .select("_id")
//           .sort({ createdAt: -1 })
//           .lean();

//       if (original30Subscription) {
//         retopupEligible30 = true;
//         retopupSubscriptionId = original30Subscription._id;
//       }
//     }

//     // Frontend ke liye Retopup fields
//     user.retopupEligible30 = retopupEligible30;
//     user.retopupSubscriptionId = retopupSubscriptionId;

//     // =========================================================
//     // 🔥 5.5 LEVEL-WISE ACTIVE TEAM CALCULATION
//     // =========================================================

//     const allUsersForTeam = await User.find(
//       {},
//       'userId sponsorId isToppedUp'
//     ).lean();

//     const directMap = new Map();

//     for (let u of allUsersForTeam) {
//       if (u.sponsorId) {
//         if (!directMap.has(u.sponsorId)) {
//           directMap.set(u.sponsorId, []);
//         }

//         directMap.get(u.sponsorId).push(u);
//       }
//     }

//     let currentLevelUsers = directMap.get(user.userId) || [];
//     let levelActiveCounts = {};

//     for (let depth = 1; depth <= 12; depth++) {
//       let activeCount = 0;
//       let nextLevelUsers = [];

//       for (let u of currentLevelUsers) {
//         if (u.isToppedUp) {
//           activeCount++;
//         }

//         const children = directMap.get(u.userId) || [];
//         nextLevelUsers.push(...children);
//       }

//       levelActiveCounts[depth] = activeCount;
//       currentLevelUsers = nextLevelUsers;
//     }

//     user.levelActiveCounts = levelActiveCounts;

//     // =========================================================
//     // Dashboard UI: Total Real Users
//     // =========================================================

//     const totalRealUsers = await User.countDocuments({
//       isFake: { $ne: true }
//     }).catch(() => 0);

//     // =========================================================
//     // 💰 6. FINAL RESPONSE
//     // =========================================================

//     res.json({
//       success: true,
//       user: user,

//       totalRealUsers: totalRealUsers,

//       income: {
//         totalDirectIncome:
//           user.totalDirectIncome || user.directIncome || 0,

//         totalLevelIncome:
//           user.totalLevelIncome || user.levelIncome || 0,

//         totalRewardIncome:
//           user.totalRewardIncome || user.rewardIncome || 0,

//         totalIncome:
//           (user.totalDirectIncome || 0) +
//           (user.totalLevelIncome || user.levelIncome || 0) +
//           (user.totalRewardIncome || 0)
//       }
//     });

//   } catch (err) {
//     console.error("Error fetching user profile:", err);

//     res.status(500).json({
//       success: false,
//       message: 'Server error'
//     });
//   }
// });



router.get('/:userId', authMiddleware, async (req, res) => {
  try {
    const rawUserId = req.params.userId;
    const loggedInUserId = Number(req.user.userId);

    // 1. Validation
    if (!rawUserId || rawUserId === "undefined") {
      return res.status(400).json({
        success: false,
        message: 'User ID is missing'
      });
    }

    let query = {};
    let targetUserId = null;

    // 2. Smart ID Detection
    if (
      mongoose.Types.ObjectId.isValid(rawUserId) &&
      rawUserId.length === 24
    ) {
      query = { _id: rawUserId };
    } else if (!isNaN(Number(rawUserId))) {
      targetUserId = Number(rawUserId);
      query = { userId: targetUserId };
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid ID format'
      });
    }

    // 3. Search Real User
    let user = await User.findOne(query).select(
      '-password -transactionPassword -resetToken -editProfileOtp -editProfileOtpExpiry -profileEditAccessExpiry -__v'
    );

    let isFake = false;

    // 4. Search Fake User if Real User not found
    if (!user) {
      const FakeUser = require('../models/FakeUser');

      user = await FakeUser.findOne(query).select('-__v');

      if (!user && typeof DummyUser !== 'undefined') {
        user = await DummyUser.findOne(query).select('-__v');
      }

      if (user) {
        isFake = true;
        user = user.toObject ? user.toObject() : user;

        if (
          user.isToppedUp &&
          (!user.packages || user.packages.length === 0)
        ) {
          user.packages = [{ amount: user.topUpAmount || 30 }];
        }
      }
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // 5. Sync Reward Income
    if (
      !isFake &&
      user.totalRewardIncome === 0 &&
      user.rewardIncome > 0
    ) {
      user.totalRewardIncome = user.rewardIncome;
      await user.save();
    }

    // Convert Mongoose Document to Plain Object
    user = user.toObject ? user.toObject() : user;

    // =========================================================
    // $30 RETOPUP ELIGIBILITY
    // ACTIVE + COMPLETED BOTH ALLOWED
    // No Stage 5 / Stage 6 restriction
    // =========================================================

    let retopupEligible30 = false;
    let retopupSubscriptionId = null;
    let retopupSubscriptionStatus = null;
    let retopupCycleNumber = null;

    if (!isFake && user.userId) {
      const original30Subscription =
        await PackageSubscription.findOne({
          userId: Number(user.userId),
          packageAmount: 30,
          status: {
            $in: ["ACTIVE", "COMPLETED"]
          }
        })
          .select("_id status cycleNumber")
          .sort({ createdAt: -1 })
          .lean();

      if (original30Subscription) {
        retopupEligible30 = true;
        retopupSubscriptionId = original30Subscription._id;
        retopupSubscriptionStatus = original30Subscription.status;
        retopupCycleNumber = original30Subscription.cycleNumber || 1;
      }
    }

    // Frontend Retopup Fields
    user.retopupEligible30 = retopupEligible30;
    user.retopupSubscriptionId = retopupSubscriptionId;
    user.retopupSubscriptionStatus = retopupSubscriptionStatus;
    user.retopupCycleNumber = retopupCycleNumber;

    // =========================================================
    // 5.5 LEVEL-WISE ACTIVE TEAM CALCULATION
    // =========================================================

    const allUsersForTeam = await User.find(
      {},
      'userId sponsorId isToppedUp'
    ).lean();

    const directMap = new Map();

    for (let u of allUsersForTeam) {
      if (u.sponsorId) {
        if (!directMap.has(u.sponsorId)) {
          directMap.set(u.sponsorId, []);
        }

        directMap.get(u.sponsorId).push(u);
      }
    }

    let currentLevelUsers = directMap.get(user.userId) || [];
    let levelActiveCounts = {};

    for (let depth = 1; depth <= 12; depth++) {
      let activeCount = 0;
      let nextLevelUsers = [];

      for (let u of currentLevelUsers) {
        if (u.isToppedUp) {
          activeCount++;
        }

        const children = directMap.get(u.userId) || [];
        nextLevelUsers.push(...children);
      }

      levelActiveCounts[depth] = activeCount;
      currentLevelUsers = nextLevelUsers;
    }

    user.levelActiveCounts = levelActiveCounts;

    // =========================================================
    // Dashboard UI: Total Real Users
    // =========================================================

    const totalRealUsers = await User.countDocuments({
      isFake: { $ne: true }
    }).catch(() => 0);

    // =========================================================
    // 6. FINAL RESPONSE
    // =========================================================

    return res.json({
      success: true,
      user: user,

      totalRealUsers: totalRealUsers,

      income: {
        totalDirectIncome:
          user.totalDirectIncome || user.directIncome || 0,

        totalLevelIncome:
          user.totalLevelIncome || user.levelIncome || 0,

        totalRewardIncome:
          user.totalRewardIncome || user.rewardIncome || 0,

        totalIncome:
          (user.totalDirectIncome || 0) +
          (user.totalLevelIncome || user.levelIncome || 0) +
          (user.totalRewardIncome || 0)
      }
    });

  } catch (err) {
    console.error("Error fetching user profile:", err);

    return res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
});



router.put('/:userId', authMiddleware, async (req, res) => {
  try {
    const targetUserId = Number(req.params.userId);
    const loggedInUserId = Number(req.user.userId);

    // 🔥 SECURITY LOCK: Sirf Admin ya wahi user update kar sake
    if (req.user.role !== 'admin' && targetUserId !== loggedInUserId) {
        return res.status(403).json({ success: false, message: "Unauthorized: You can only update your own profile." });
    }

    const { walletAddress, oldTxnPassword, name, email, mobile } = req.body;

    const user = await User.findOne({ userId: targetUserId });
    if (!user) return res.status(404).json({ message: 'User not found' });

    // Transaction Password Verify
    if (!oldTxnPassword || oldTxnPassword !== user.transactionPassword) {
      return res.status(403).json({ message: 'Invalid Transaction Password.' });
    }

    // 🔒 PERMANENT WALLET LOCK & HISTORY LOGIC
    if (walletAddress && walletAddress.trim() !== '') {
      
      // Agar pehle se address hai aur wo change karne ki koshish kar raha hai, toh block karo
      if (user.walletAddress && user.walletAddress.trim() !== '' && walletAddress !== user.walletAddress) {
        return res.status(403).json({ message: 'Wallet Locked: Wallet address cannot be changed once it is set.' });
      }
      
      // Agar address khali tha, toh usko update karne do aur History mein daal do
      if (walletAddress !== user.walletAddress) {
        
        // 🔥 NAYA LOGIC: History array banaiye aur First-time entry daaliye
        if (!user.walletAddressHistory) {
            user.walletAddressHistory = [];
        }
        
        user.walletAddressHistory.push({
            address: walletAddress.trim(), // Jo naya address dala gaya hai
            changedAt: new Date(),
            updatedBy: "User" // 👈 User ne khud set kiya hai, ye track ho gaya
        });

        // Final address database mein save ho raha hai
        user.walletAddress = walletAddress.trim();
        user.walletAddressChangeCount = (user.walletAddressChangeCount || 0) + 1;
        user.walletAddressChangeWindowStart = new Date();
      }
    }

    if (name) user.name = name;
    if (email) user.email = email;
    if (mobile) user.mobile = mobile;

    await user.save();
    // res.json({ success: true, message: 'Profile updated successfully', user: user });
    res.json({
  success: true,
  message: 'Profile updated successfully',
  user: {
    userId: user.userId,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    walletAddress: user.walletAddress,
    walletAddressChangeCount: user.walletAddressChangeCount
  }
});
  } catch (err) {
    console.error('Profile Update Error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});


// ---------------------------
// 3. CHECK WALLET
// ---------------------------
router.post('/check-wallet', async (req, res) => {
  const { walletAddress } = req.body;
  const exists = await User.findOne({ walletAddress });
  res.json({ exists: !!exists });
});


// ---------------------------
// 4. PASSWORD CHANGE - 🔥 SECURED WITH authMiddleware
// ---------------------------
router.put('/change-password/:userId', authMiddleware, async (req, res) => {
  const targetUserId = Number(req.params.userId);
  const loggedInUserId = Number(req.user.userId);

  // 🔥 SECURITY LOCK: Sirf apna password badal sakta hai
  if (req.user.role !== 'admin' && targetUserId !== loggedInUserId) {
      return res.status(403).json({ success: false, message: "Unauthorized access." });
  }

  const { oldPassword, newPassword, oldTxnPassword, newTxnPassword } = req.body;
  
  try {
    const user = await User.findOne({ userId: targetUserId });
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (oldPassword && newPassword) {
      if (oldPassword !== user.password) {
        return res.status(403).json({ message: 'Incorrect old login password' });
      }
      user.password = newPassword; 
    }

    if (oldTxnPassword && newTxnPassword) {
      if (oldTxnPassword !== user.transactionPassword) {
        return res.status(403).json({ message: 'Incorrect old transaction password' });
      }
      user.transactionPassword = newTxnPassword; 
    }

    await user.save();
    res.json({ message: 'Password(s) updated successfully' });

  } catch (err) {
    console.error('Password change error:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get User By ID — always keep this route at the bottom
// router.get('/:userId', authMiddleware, getUserById);
 

// Ye aapki file ki sabse aakhiri line honi chahiye 👇
module.exports = router;