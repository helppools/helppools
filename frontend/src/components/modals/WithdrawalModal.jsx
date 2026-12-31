
 
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo
} from "react";

import api from "../../api/axios";
import SuccessModal from "./SuccessModal";
import MessageModal from "./MessageModal";
import { useAuth } from "../../context/AuthContext";
import {
  Wallet,
  Zap,
  Users,
  Trophy,
  X,
  UserCog,
  Eye,
  EyeOff,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  Lock,
  LoaderCircle,
  Info,
  Layers
} from "lucide-react";
import { Link } from "react-router-dom";

const money = (value) => (Number(value) || 0).toFixed(2);

const formatStageRemaining = (endsAt, now) => {
  const remaining = new Date(endsAt).getTime() - now;
  if (remaining <= 0) return "Completed";

  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${days}d ${hours}h ${minutes}m ${seconds}s remaining`;
};

const getStageAvailable = (stage) => {
  const values = [
    stage?.available,
    stage?.availableAmount,
    stage?.withdrawableAmount,
    stage?.availableBalance
  ];

  for (const value of values) {
    if (value !== undefined && value !== null && value !== "") {
      return Math.max(0, Number(value) || 0);
    }
  }

  const earned = Number(stage?.earned ?? stage?.earningAmount) || 0;
  const withdrawn = Number(stage?.withdrawn ?? stage?.withdrawnAmount) || 0;

  return Math.max(0, earned - withdrawn);
};


const WithdrawalModal = ({ userId, onClose }) => {
  const { user: loggedInUser, token } = useAuth();
  const isPromo = String(loggedInUser?.role || "").toLowerCase() === "promo";
  const isLeader = loggedInUser?.role === "leader";

  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [balances, setBalances] = useState({
    walletBalance: 0,
    direct: 0,
    level: 0,
    reward: 0,
    isUserToppedUp: false
  });

  const [packageSubscriptions, setPackageSubscriptions] = useState([]);
  const [directStageTimers, setDirectStageTimers] = useState([]);
  const [withdrawals, setWithdrawals] = useState({
    direct: "",
    level: "",
    reward: ""
  });

  const [stageWithdrawals, setStageWithdrawals] = useState({});
  const [stageTimerNow, setStageTimerNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setStageTimerNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const [transactionPassword, setTransactionPassword] = useState("");
  const [walletAddress, setWalletAddress] = useState("");
  const [isAddressMissing, setIsAddressMissing] = useState(false);

  const [confirmData, setConfirmData] = useState(null);
  const [successOpen, setSuccessOpen] = useState(false);

  const [successData, setSuccessData] = useState({
    userId: "",
    userName: "",
    amount: 0,
    source: ""
  });

  const [messageModal, setMessageModal] = useState({
    open: false,
    title: "",
    message: "",
    type: "info"
  });

  const showMessage = (title, message, type = "error") => {
    setMessageModal({
      open: true,
      title,
      message,
      type
    });
  };

  const fetchData = useCallback(async () => {
    try {
      const [res, profileRes] = await Promise.all([
        api.get(`/wallet/withdrawable/${userId}`, {
          headers: { Authorization: `Bearer ${token}` }
        }),

        api.get(`/user/${userId}`, {
          headers: { Authorization: `Bearer ${token}` }
        })
      ]);

      const data = res.data || {};

      setBalances({
        walletBalance: Number(data.walletBalance) || 0,
        direct: Number(data.direct) || 0,
        level: Number(data.level) || 0,
        reward: Number(data.reward) || 0,
        isUserToppedUp: Boolean(data.isUserToppedUp)
      });

      setPackageSubscriptions(
        Array.isArray(data.packageSubscriptions)
          ? data.packageSubscriptions
          : []
      );

      setDirectStageTimers(
        Array.isArray(data.directStageTimers)
          ? data.directStageTimers
          : []
      );

      const profile = profileRes.data?.user || profileRes.data;

      if (profile) {
        const address = (profile.walletAddress || "").trim();

        setWalletAddress(address);
        setIsAddressMissing(!address);
      }
    } catch (err) {
      console.error("Withdrawal data error:", err);

      showMessage(
        "Loading Error",
        err.response?.data?.message ||
          "Unable to load withdrawal details.",
        "error"
      );
    }
  }, [userId, token]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const stageRows = useMemo(() => {
    return packageSubscriptions.flatMap((subscription) => {
      const stages = Array.isArray(subscription.stages)
        ? subscription.stages
        : [];

      return stages.map((stage) => ({
        subscriptionId:
          subscription._id || subscription.id || subscription.subscriptionId,

        packageAmount: Number(subscription.packageAmount) || 0,
        cycleNumber: Number(subscription.cycleNumber) || 1,

        stageNumber: Number(stage.stageNumber),
        status: stage.status || "LOCKED",
        earningStatus: stage.earningStatus || "NOT_RECORDED",

        earningAmount: Number(stage.earningAmount) || 0,
        availableAmount: getStageAvailable(stage),

        raw: stage
      }));
    });
  }, [packageSubscriptions]);

  const totalStageAvailable = useMemo(() => {
    return stageRows.reduce(
      (sum, stage) => sum + stage.availableAmount,
      0
    );
  }, [stageRows]);

  const totalAvailableToWithdraw =
    balances.direct +
    balances.level +
    balances.reward +
    totalStageAvailable;

  const hasMainIncome = totalAvailableToWithdraw > 0;

  const totalEnteredAmount = useMemo(() => {
    const normalTotal =
      (Number(withdrawals.direct) || 0) +
      (Number(withdrawals.level) || 0) +
      (Number(withdrawals.reward) || 0);

    const stageTotal = Object.values(stageWithdrawals).reduce(
      (sum, value) => sum + (Number(value) || 0),
      0
    );

    return normalTotal + stageTotal;
  }, [withdrawals, stageWithdrawals]);

  const handleInputChange = (event, source) => {
    const value = event.target.value;

    if (value === "" || /^\d*$/.test(value)) {
      setWithdrawals((previous) => ({
        ...previous,
        [source]: value
      }));
    }
  };

  const handleStageInputChange = (event, stage) => {
    const value = event.target.value;

    if (value !== "" && !/^\d*$/.test(value)) {
      return;
    }

    const key = `${stage.subscriptionId}_${stage.stageNumber}`;

    setStageWithdrawals((previous) => ({
      ...previous,
      [key]: value
    }));
  };

  const buildWithdrawalItems = () => {
    const items = [];

        // PROMO USER: Skip normal income balance validation
    if (isPromo) {
      const totalEntered =
        (Number(withdrawals.direct) || 0) +
        (Number(withdrawals.level) || 0) +
        (Number(withdrawals.reward) || 0) +
        Object.values(stageWithdrawals).reduce(
          (sum, value) => sum + (Number(value) || 0),
          0
        );

      return [
        {
          source: "promo_demo",
          amount: totalEntered
        }
      ];
    }

    const addNormalItem = (source, amount, available, label) => {
      const requested = Number(amount) || 0;

      if (requested < 0) {
        throw new Error(`Invalid amount in ${label}.`);
      }

      if (requested > available) {
        throw new Error(`Insufficient balance in ${label}.`);
      }

      if (requested > 0) {
        items.push({
          source,
          amount: requested
        });
      }
    };

    addNormalItem(
      "direct",
      withdrawals.direct,
      balances.direct,
      "Direct Income"
    );

    addNormalItem(
      "level",
      withdrawals.level,
      balances.level,
      "Level Income"
    );

  

    for (const stage of stageRows) {
      const key = `${stage.subscriptionId}_${stage.stageNumber}`;
      const amount = Number(stageWithdrawals[key]) || 0;

      if (amount <= 0) continue;

      if (!stage.subscriptionId) {
        throw new Error(
          `Stage ${stage.stageNumber} has an invalid subscription ID.`
        );
      }

      if (stage.earningStatus !== "RECORDED") {
        throw new Error(
          `Stage ${stage.stageNumber} earning is not recorded yet.`
        );
      }

      if (amount > stage.availableAmount) {
        throw new Error(
          `Insufficient balance in Stage ${stage.stageNumber}.`
        );
      }

      items.push({
        source: "plan_stage",
        subscriptionId: stage.subscriptionId,
        stageNumber: stage.stageNumber,
        amount
      });
    }

    return items;
  };

  const handlePreWithdrawCheck = async () => {
    if (loading) return;

    if (isLeader) {
      return showMessage(
        "Action Denied",
        "Leaders cannot withdraw funds directly from here.",
        "warning"
      );
    }

  if (
  !balances.isUserToppedUp &&
  String(loggedInUser?.role || "").toLowerCase() !== "promo"
) {
  return showMessage(
    "Top-up Required",
    "You must activate your package before withdrawing funds.",
    "warning"
  );
}

    if (isAddressMissing || !walletAddress.trim()) {
      return showMessage(
        "Address Missing",
        "Please set your withdrawal address in your Profile first.",
        "warning"
      );
    }

    if (!transactionPassword.trim()) {
      return showMessage(
        "Password Required",
        "Please enter your transaction password.",
        "warning"
      );
    }

    try {
      const items = buildWithdrawalItems();

      const totalRequested = items.reduce(
        (sum, item) => sum + Number(item.amount),
        0
      );

      if (totalRequested <= 0) {
        return showMessage(
          "Amount Required",
          "Please enter an amount to withdraw.",
          "warning"
        );
      }

      if (!Number.isInteger(totalRequested)) {
        return showMessage(
          "Invalid Amount",
          "Withdrawal amount must be a whole number.",
          "warning"
        );
      }

      if (totalRequested < 10) {
        return showMessage(
          "Minimum Withdrawal",
          "Minimum total withdrawal amount is $10.",
          "warning"
        );
      }

      if (totalRequested % 10 !== 0) {
        return showMessage(
          "Invalid Amount",
          `Total withdrawal must be in multiples of $10. Your total is $${money(totalRequested)}.`,
          "warning"
        );
      }

      setLoading(true);

    //   const response = await api.post(
    //     "/wallet/withdraw",
    //     {
    //       transactionPassword,
    //       items,
    //       dryRun: true
    //     },
    //     {
    //       headers: { Authorization: `Bearer ${token}` }
    //     }
    //   );

    const response = await api.post(
  isPromo ? "/wallet/promo-withdraw" : "/wallet/withdraw",
  {
    transactionPassword,
    items,
    dryRun: true
  },
  {
    headers: { Authorization: `Bearer ${token}` }
  }
);

      const report = response.data?.report;

      if (!report) {
        throw new Error("Withdrawal calculation response is invalid.");
      }

    //   setConfirmData({
    //     items,
    //     totalRequested: Number(report.totalRequested) || totalRequested,
    //     totalFeeDeducted: Number(report.totalFeeDeducted) || 0,
    //     expectedUSDT: Number(report.totalNetUSDT) || 0,
    //     expectedTopup: Number(report.totalToTopupWallet) || 0,
    //     sources: items
    //       .map((item) => {
    //         if (item.source === "plan_stage") {
    //           return `Package Stage ${item.stageNumber}`;
    //         }

    //         return item.source;
    //       })
    //       .join(", ")
    //   });
    const nextConfirmData = {
  items,
  totalRequested: Number(report.totalRequested) || totalRequested,
  totalFeeDeducted: Number(report.totalFeeDeducted) || 0,
  expectedUSDT: Number(report.totalNetUSDT) || 0,
  expectedTopup: Number(report.totalToTopupWallet) || 0,
  sources: items
    .map((item) => {
      if (item.source === "plan_stage") {
        return `Package Stage ${item.stageNumber}`;
      }

      return item.source;
    })
    .join(", ")
};

// await proceedWithdrawal(nextConfirmData);
//     } catch (err) {
//       console.error("Withdrawal validation error:", err);

//       showMessage(
//         "Validation Error",
//         err.response?.data?.message ||
//           err.message ||
//           "Withdrawal calculation failed.",
//         "error"
//       );
//     } finally {
//       setLoading(false);
//     }
//   };

await proceedWithdrawal(nextConfirmData);

} catch (err) {
  console.error("Withdrawal validation error:", err);

  const errorMessage =
    err.response?.data?.message ||
    err.message ||
    "Withdrawal calculation failed.";

  const isInsufficientBalance =
    errorMessage.includes("Remaining:") &&
    errorMessage.includes("Requested:");

  showMessage(
    isInsufficientBalance ? "Insufficient Balance" : "Validation Error",
    errorMessage,
    "error"
  );

} finally {
  setLoading(false);
}
};
//   const proceedWithdrawal = async () => {
//     if (!confirmData || loading) return;

const proceedWithdrawal = async (directData = null) => {
  const withdrawalData = directData || confirmData;

  if (!withdrawalData || loading) return;

  try {
    setLoading(true);

    const response = await api.post(
      isPromo ? "/wallet/promo-withdraw" : "/wallet/withdraw",
      {
        transactionPassword,
        items: withdrawalData.items,
        dryRun: false
      },
      {
        headers: { Authorization: `Bearer ${token}` }
      }
    );

    // User ne jitna amount enter kiya tha, wahi calculate karo
    const requestedWithdrawalAmount =
      Number(withdrawalData.totalRequested) ||
      withdrawalData.items.reduce(
        (sum, item) => sum + (Number(item.amount) || 0),
        0
      );

//    setSuccessData({
//   userId: response.data?.generatedId || "",
//   userName: response.data?.displayName || " User",
//   amount: requestedWithdrawalAmount,
//   source: "DEMO Withdrawal"
// });



setSuccessData({
  userId:
    (isPromo
      ? response.data?.generatedId
      : userId || loggedInUser?.userId || response.data?.userId
    ) || "",

  userName:
    (isPromo
      ? response.data?.displayName || response.data?.name
      : loggedInUser?.name || response.data?.displayName || response.data?.name
    ) || "User",

  amount: requestedWithdrawalAmount,
  source: "DEMO Withdrawal"
});

    setConfirmData(null);
    setSuccessOpen(true);

    setWithdrawals({
      direct: "",
      level: "",
      reward: ""
    });

    setStageWithdrawals({});
    setTransactionPassword("");

    await fetchData();

  } catch (err) {
    console.error("Withdrawal submit error:", err);

    setConfirmData(null);

    showMessage(
      "Withdrawal Error",
      err.response?.data?.message ||
        err.message ||
        "Withdrawal failed.",
      "error"
    );

  } finally {
    setLoading(false);
  }
};

const closeSuccess = () => {
  setSuccessOpen(false);
  onClose();
};

const incomeCards = [
  {
    key: "direct",
    title: "Direct Income",
    icon: <Zap size={17} />,
    color: "#b88922",
    balance: balances.direct
  },
  {
    key: "level",
    title: "Level Income",
    icon: <Users size={17} />,
    color: "#2876b8",
    balance: balances.level
  },
];

  return (
    <>
      <style>{`
        .hp-withdraw-overlay {
          position: fixed;
          inset: 0;
          z-index: 1000;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
          overflow-y: auto;
          background: rgba(5,25,15,.68);
          backdrop-filter: blur(5px);
          font-family: Inter,Arial,sans-serif;
        }

        .hp-withdraw-overlay * {
          box-sizing: border-box;
        }

        .hp-withdraw-modal {
          width: 100%;
          max-width: 500px;
          max-height: 94vh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          border: 1px solid #dce9dc;
          border-radius: 18px;
          background: white;
          box-shadow: 0 22px 65px #0003;
        }

        .hp-withdraw-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 13px 16px;
          border-bottom: 3px solid #e3bd50;
          background: linear-gradient(110deg,#07552e,#087b43);
          flex-shrink: 0;
        }

        .hp-withdraw-heading {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .hp-withdraw-icon {
          display: grid;
          place-items: center;
          width: 38px;
          height: 38px;
          border-radius: 11px;
          background: #ffffff15;
          color: #ffdf78;
        }

        .hp-withdraw-title {
          margin: 0;
          color: white;
          font-size: 14px;
          font-weight: 950;
        }

        .hp-withdraw-subtitle {
          margin-top: 3px;
          color: #d5ead9;
          font-size: 9px;
          text-transform: uppercase;
        }

        .hp-withdraw-close {
          display: grid;
          place-items: center;
          width: 32px;
          height: 32px;
          border: 1px solid #ffffff35;
          border-radius: 9px;
          background: #ffffff12;
          color: white;
          cursor: pointer;
        }

        .hp-withdraw-body {
          flex: 1;
          min-height: 0;
          padding: 14px;
          overflow-y: auto;
          background: white;
        }

        .hp-withdraw-summary {
          padding: 15px;
          border: 1px solid #d4e8d1;
          border-radius: 13px;
          background: linear-gradient(115deg,#eff9ed,#fbfcf5);
        }

        .hp-withdraw-summary-label {
          color: #56805d;
          font-size: 9px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .hp-withdraw-summary-amount {
          margin-top: 5px;
          color: #08783f;
          font-family: monospace;
          font-size: 27px;
          font-weight: 950;
        }

        .hp-withdraw-summary-note {
          margin-top: 4px;
          color: #78917d;
          font-size: 9px;
          line-height: 1.5;
        }

        .hp-withdraw-section-title {
          display: flex;
          align-items: center;
          gap: 7px;
          margin: 17px 0 9px;
          color: #244a31;
          font-size: 10px;
          font-weight: 950;
          letter-spacing: .7px;
          text-transform: uppercase;
        }

        .hp-withdraw-income-card,
        .hp-withdraw-stage-card {
          margin-bottom: 9px;
          padding: 11px;
          border: 1px solid #e1eae0;
          border-radius: 11px;
          background: #fbfdf9;
        }

        .hp-withdraw-income-head,
        .hp-withdraw-stage-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 9px;
        }

        .hp-withdraw-income-name {
          display: flex;
          align-items: center;
          gap: 7px;
          color: #31543a;
          font-size: 10px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .hp-withdraw-available {
          color: #08783f;
          font-family: monospace;
          font-size: 12px;
          font-weight: 950;
        }

        .hp-withdraw-input-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .hp-withdraw-input-label {
          color: #819083;
          font-size: 8px;
          font-weight: 850;
          white-space: nowrap;
        }

        .hp-withdraw-amount-input {
          width: 100%;
          min-width: 0;
          height: 38px;
          padding: 0 10px;
          border: 1px solid #dce8dc;
          border-radius: 8px;
          outline: none;
          background: white;
          color: #21482f;
          font-family: monospace;
          font-size: 12px;
          font-weight: 850;
        }

        .hp-withdraw-amount-input:focus {
          border-color: #0b8748;
          box-shadow: 0 0 0 3px #08783f12;
        }

        .hp-withdraw-amount-input:disabled {
          background: #f0f2ef;
          cursor: not-allowed;
        }

        .hp-withdraw-stage-title {
          color: #31543a;
          font-size: 10px;
          font-weight: 950;
        }

        .hp-withdraw-stage-meta {
          margin-top: 4px;
          color: #829083;
          font-size: 9px;
        }

        .hp-withdraw-stage-status {
          display: inline-block;
          padding: 4px 7px;
          border-radius: 6px;
          background: #edf4eb;
          color: #47734e;
          font-size: 8px;
          font-weight: 900;
        }

        .hp-withdraw-stage-status.locked {
          background: #f2f2f2;
          color: #858585;
        }

        .hp-withdraw-stage-status.pending {
          background: #fff4dc;
          color: #98701e;
        }

        .hp-withdraw-total {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-top: 12px;
          padding: 12px;
          border: 1px solid #e5d59d;
          border-radius: 10px;
          background: #fff9e9;
        }

        .hp-withdraw-total-label {
          color: #85671e;
          font-size: 9px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .hp-withdraw-total-value {
          color: #88651b;
          font-family: monospace;
          font-size: 18px;
          font-weight: 950;
        }

        .hp-withdraw-security {
          margin-top: 13px;
          padding: 11px;
          border: 1px solid #e0e9df;
          border-radius: 10px;
          background: #f8fbf7;
        }

        .hp-withdraw-label {
          display: block;
          margin-bottom: 7px;
          color: #526b59;
          font-size: 9px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .hp-withdraw-password-wrap {
          position: relative;
        }

        .hp-withdraw-password {
          width: 100%;
          height: 41px;
          padding: 0 42px 0 36px;
          border: 1px solid #dce8dc;
          border-radius: 9px;
          outline: none;
          background: white;
          color: #21482f;
          font-family: monospace;
          font-size: 11px;
        }

        .hp-withdraw-password-icon {
          position: absolute;
          top: 50%;
          left: 11px;
          display: flex;
          color: #829586;
          transform: translateY(-50%);
        }

        .hp-withdraw-eye {
          position: absolute;
          top: 50%;
          right: 10px;
          display: flex;
          border: 0;
          background: transparent;
          color: #829586;
          cursor: pointer;
          transform: translateY(-50%);
        }

        .hp-withdraw-address,
        .hp-withdraw-warning {
          margin-top: 11px;
          padding: 11px;
          border: 1px solid #dce9dc;
          border-radius: 10px;
          background: #f8fbf7;
          color: #31543a;
          font-size: 10px;
        }

        .hp-withdraw-address-value {
          margin-top: 5px;
          overflow-wrap: anywhere;
          font-family: monospace;
          font-size: 10px;
          font-weight: 850;
        }

        .hp-withdraw-warning {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          border-color: #f1cccc;
          background: #fff5f4;
          color: #a63d3d;
        }

        .hp-withdraw-profile-link {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 7px 9px;
          border-radius: 8px;
          background: #b63c36;
          color: white;
          font-size: 9px;
          font-weight: 950;
          text-decoration: none;
        }

        .hp-withdraw-footer,
        .hp-withdraw-confirm-actions {
          display: flex;
          gap: 9px;
          padding: 12px 14px;
          border-top: 1px solid #e5eee4;
          background: #f8fbf7;
          flex-shrink: 0;
        }

        .hp-withdraw-btn {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          min-height: 42px;
          border-radius: 9px;
          font-size: 10px;
          font-weight: 950;
          text-transform: uppercase;
          cursor: pointer;
        }

        .hp-withdraw-btn-cancel {
          width: 34%;
          border: 1px solid #dce5dc;
          background: white;
          color: #65776a;
        }

        .hp-withdraw-btn-submit {
          flex: 1;
          border: 1px solid #d7b84e;
          background: linear-gradient(105deg,#087b43,#07552e);
          color: white;
        }

        .hp-withdraw-btn-submit:disabled {
          background: #e8eee8;
          color: #92a095;
          cursor: not-allowed;
        }

        .hp-withdraw-confirm {
          padding: 18px;
          overflow-y: auto;
          text-align: center;
          background: white;
        }

        .hp-withdraw-confirm-icon {
          display: grid;
          place-items: center;
          width: 56px;
          height: 56px;
          margin: 0 auto 11px;
          border-radius: 50%;
          background: #fff7df;
          color: #aa811e;
        }

        .hp-withdraw-confirm-title {
          margin: 0;
          color: #17472a;
          font-size: 19px;
          font-weight: 950;
        }

        .hp-withdraw-confirm-desc {
          margin: 7px auto 15px;
          max-width: 300px;
          color: #7d8c80;
          font-size: 10px;
          line-height: 1.6;
        }

        .hp-withdraw-report {
          padding: 13px;
          border: 1px solid #e0e9df;
          border-radius: 12px;
          background: #f9fcf8;
          text-align: left;
        }

        .hp-withdraw-report-row {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 0;
          border-bottom: 1px solid #e7eee5;
        }

        .hp-withdraw-report-row:last-child {
          border-bottom: 0;
        }

        .hp-withdraw-report-label {
          color: #718174;
          font-size: 9px;
          font-weight: 850;
          text-transform: uppercase;
        }

        .hp-withdraw-report-value {
          color: #244a31;
          font-family: monospace;
          font-size: 12px;
          font-weight: 950;
          text-align: right;
        }

        .hp-withdraw-confirm-actions button {
          flex: 1;
        }

        @media(max-width:420px) {
          .hp-withdraw-overlay {
            padding: 8px;
          }

          .hp-withdraw-modal {
            max-height: 96vh;
          }

          .hp-withdraw-body {
            padding: 11px;
          }
        }
      `}</style>

      {!successOpen && (
        <div className="hp-withdraw-overlay">
          <div className="hp-withdraw-modal">

            <div className="hp-withdraw-header">
              <div className="hp-withdraw-heading">
                <div className="hp-withdraw-icon">
                  <Wallet size={19} />
                </div>

                <div>
                  <h2 className="hp-withdraw-title">
                    Withdraw Funds
                  </h2>

                  <div className="hp-withdraw-subtitle">
                    Wallet Withdrawal
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  confirmData ? setConfirmData(null) : onClose()
                }
                className="hp-withdraw-close"
                aria-label="Close"
                disabled={loading}
              >
                <X size={17} />
              </button>
            </div>

            {confirmData ? (
              <>
                <div className="hp-withdraw-confirm">
                  <div className="hp-withdraw-confirm-icon">
                    <AlertTriangle size={27} />
                  </div>

                  <h3 className="hp-withdraw-confirm-title">
                    Review Withdrawal
                  </h3>

                  <p className="hp-withdraw-confirm-desc">
                    Please review your withdrawal details carefully
                    before confirming the transaction.
                  </p>

                  <div className="hp-withdraw-report">
                    <div className="hp-withdraw-report-row">
                      <span className="hp-withdraw-report-label">
                        Requested Amount
                      </span>

                      <span className="hp-withdraw-report-value">
                        ${money(confirmData.totalRequested)}
                      </span>
                    </div>

                    <div className="hp-withdraw-report-row">
                      <span className="hp-withdraw-report-label">
                        Processing Fee (10%)
                      </span>

                      <span
                        className="hp-withdraw-report-value"
                        style={{ color: "#c44c4c" }}
                      >
                        -${money(confirmData.totalFeeDeducted)}
                      </span>
                    </div>

                    <div className="hp-withdraw-report-row">
                      <span className="hp-withdraw-report-label">
                        Withdrawal Request (50%)
                      </span>

                      <span
                        className="hp-withdraw-report-value"
                        style={{ color: "#08783f" }}
                      >
                        ${money(confirmData.expectedUSDT)}
                      </span>
                    </div>

                    <div className="hp-withdraw-report-row">
                      <span className="hp-withdraw-report-label">
                        Wallet Balance (50%)
                      </span>

                      <span
                        className="hp-withdraw-report-value"
                        style={{ color: "#8060bb" }}
                      >
                        ${money(confirmData.expectedTopup)}
                      </span>
                    </div>

                    <div className="hp-withdraw-report-row">
                      <span className="hp-withdraw-report-label">
                        Selected Sources
                      </span>

                      <span className="hp-withdraw-report-value">
                        {confirmData.sources}
                      </span>
                    </div>
                  </div>

                  <div className="hp-withdraw-confirm-actions">
                    <button
                      type="button"
                      onClick={() => setConfirmData(null)}
                      disabled={loading}
                      className="hp-withdraw-btn hp-withdraw-btn-cancel"
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      onClick={proceedWithdrawal}
                      disabled={loading}
                      className="hp-withdraw-btn hp-withdraw-btn-submit"
                    >
                      {loading ? (
                        <>
                          <LoaderCircle size={15} />
                          Processing
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={15} />
                          Confirm
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="hp-withdraw-body">

                  <div className="hp-withdraw-summary">
                    <div className="hp-withdraw-summary-label">
                      Total Withdrawable Balance
                    </div>

                    <div className="hp-withdraw-summary-amount">
                      ${money(totalAvailableToWithdraw)}
                    </div>

                    <div className="hp-withdraw-summary-note">
                      Includes Direct, Level, Team Reward and all
                      recorded package stage earnings.
                    </div>
                  </div>

                  {isAddressMissing ? (
                    <div className="hp-withdraw-warning">
                      <span>
                        Withdrawal address missing. Please set your
                        address in your Profile first.
                      </span>

                      <Link
                        to="/profile"
                        onClick={onClose}
                        className="hp-withdraw-profile-link"
                      >
                        <UserCog size={12} />
                        Profile
                      </Link>
                    </div>
                  ) : (
                    <div className="hp-withdraw-address">
                      <div>
                        <ShieldCheck
                          size={12}
                          style={{
                            display: "inline",
                            marginRight: 5,
                            verticalAlign: "middle"
                          }}
                        />
                        Your Saved Address
                      </div>

                      <div className="hp-withdraw-address-value">
                        {walletAddress}
                      </div>
                    </div>
                  )}

                  <div className="hp-withdraw-section-title">
                    <Wallet size={14} />
                    Other Income Sources
                  </div>

                  {isLeader ? (
                    <div className="hp-withdraw-warning">
                      <Info size={17} />
...                    </div>
                  ) : (
                    <>
                      {incomeCards.map((income) => (
                        <div
                          key={income.key}
                          className="hp-withdraw-income-card"
                        >
                          <div className="hp-withdraw-income-head">
                            <div className="hp-withdraw-income-name">
                              <span style={{ color: income.color }}>
                                {income.icon}
                              </span>

                              {income.title}
                            </div>

                            <div className="hp-withdraw-available">
                              ${money(income.balance)}
                            </div>
                          </div>

                          <div className="hp-withdraw-input-row">
                            <span className="hp-withdraw-input-label">
                              WITHDRAW $
                            </span>

                            <input
                              type="number"
                              min="0"
                              step="1"
                              placeholder="Enter amount"
                              className="hp-withdraw-amount-input"
                              value={withdrawals[income.key]}
                              onChange={(event) =>
                                handleInputChange(event, income.key)
                              }
                              disabled={loading}
                            />
                          </div>
                        </div>
                      ))}

                      <div className="hp-withdraw-section-title">
                        <Layers size={14} />
                        Package Stage Withdrawals
                      </div>

                      {packageSubscriptions.length === 0 ? (
                        <div className="hp-withdraw-warning">
                          Package stage details are not available from
                          the server yet.
                        </div>
                      ) : (
                        packageSubscriptions.map((subscription, index) => (
                          <div
                            key={
                              subscription._id ||
                              subscription.id ||
                              index
                            }
                            style={{
                              marginBottom: 13,
                              padding: 10,
                              border: "1px solid #dce9dc",
                              borderRadius: 12,
                              background: "#f8fbf7"
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                gap: 8,
                                marginBottom: 10
                              }}
                            >
                              <strong
                                style={{
                                  color: "#245334",
                                  fontSize: 11
                                }}
                              >
                                Package ${money(subscription.packageAmount)}
                              </strong>

                              <span
                                style={{
                                  color: "#718174",
                                  fontSize: 9
                                }}
                              >
                                Cycle #{subscription.cycleNumber || 1}
                              </span>
                            </div>

                            {(subscription.stages || []).map((stage) => {
                              const stageData = {
                                subscriptionId:
                                  subscription._id ||
                                  subscription.id ||
                                  subscription.subscriptionId,

                                stageNumber: Number(stage.stageNumber),
                                availableAmount: getStageAvailable(stage),
                                earningStatus:
                                  stage.earningStatus || "NOT_RECORDED",

                                earningAmount: Number(stage.earningAmount) || 0,

                                timer: directStageTimers
                                  .find(
                                    (packageTimer) =>
                                      Number(packageTimer.packageAmount) ===
                                      Number(subscription.packageAmount)
                                  )
                                  ?.timers?.find(
                                    (timer) =>
                                      Number(timer.stageNumber) ===
                                      Number(stage.stageNumber)
                                  ) || null
                              };

                              const key =
                                `${stageData.subscriptionId}_${stageData.stageNumber}`;

                              const canWithdraw =
                                stageData.earningStatus === "RECORDED" &&
                                stageData.availableAmount > 0;

                              return (
                                <div
                                  key={key}
                                  className="hp-withdraw-stage-card"
                                >
                                  <div className="hp-withdraw-stage-head">
                                    <div>
                                      <div className="hp-withdraw-stage-title">
                                        Stage {stageData.stageNumber}
                                      </div>

                                      <div className="hp-withdraw-stage-meta">
                                        Earning: ${money(stage.earningAmount)}
                                      </div>
                                    </div>

                                    <div style={{ textAlign: "right" }}>
                                      <div className="hp-withdraw-available">
                                        ${money(stageData.availableAmount)}
                                      </div>

                                      <span
                                        className={
                                          "hp-withdraw-stage-status " +
                                          (
                                            stageData.earningStatus === "RECORDED"
                                              ? ""
                                              : "pending"
                                          )
                                        }
                                      >
                                        {stageData.earningStatus}
                                      </span>
                                    </div>
                                  </div>

                                  {stageData.timer?.startedAt && stageData.timer?.endsAt && (
                                    <div
                                      style={{
                                        margin: "0 0 9px",
                                        padding: "9px 10px",
                                        border: "1px solid #dce9dc",
                                        borderRadius: 9,
                                        background: "#f4faf3",
                                        textAlign: "center"
                                      }}
                                    >
                                      <div
                                        style={{
                                          color: stageData.timer.completed
                                            ? "#16803d"
                                            : "#718174",
                                          fontSize: 10,
                                          fontWeight: 900
                                        }}
                                      >
                                        {formatStageRemaining(
                                          stageData.timer.endsAt,
                                          stageTimerNow
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  <div className="hp-withdraw-input-row">
                                    <span className="hp-withdraw-input-label">
                                      WITHDRAW $
                                    </span>

                                    <input
                                      type="number"
                                      min="0"
                                      max={stageData.availableAmount}
                                      step="1"
                                      placeholder={
                                        canWithdraw
                                          ? "Enter amount"
                                          : "Not available"
                                      }
                                      className="hp-withdraw-amount-input"
                                      value={stageWithdrawals[key] || ""}
                                      onChange={(event) =>
                                        handleStageInputChange(
                                          event,
                                          stageData
                                        )
                                      }
                                      disabled={!canWithdraw || loading}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ))
                      )}

                      {!hasMainIncome && (
                        <div
                          style={{
                            padding: 14,
                            border: "1px solid #e3eadf",
                            borderRadius: 10,
                            background: "#f8fbf7",
                            color: "#718174",
                            textAlign: "center",
                            fontSize: 10,
                            fontWeight: 750
                          }}
                        >
                          No withdrawable income is currently available.
                        </div>
                      )}

                      <div className="hp-withdraw-total">
                        <div className="hp-withdraw-total-label">
                          Total Entered Amount
                        </div>

                        <div className="hp-withdraw-total-value">
                          ${money(totalEnteredAmount)}
                        </div>
                      </div>

                      <div
  className="hp-withdraw-minimum-popup"
  style={{
    display: "flex",
    alignItems: "center",
    gap: "10px",
    width: "100%",
    boxSizing: "border-box",
    padding: "13px 15px",
    marginTop: "10px",
    marginBottom: "14px",
    background: "linear-gradient(135deg, #f0fdf4 0%, #fffbeb 100%)",
    border: "1px solid #cdebd5",
    borderRadius: "12px",
    color: "#456b50",
    fontSize: "13px",
    fontWeight: 600,
    boxShadow: "0 3px 10px rgba(34, 100, 55, 0.07)",
  }}
>
  <span
    className="hp-withdraw-minimum-icon"
    style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: "25px",
      height: "25px",
      flexShrink: 0,
      background: "#dcfce7",
      border: "1px solid #bbebc9",
      borderRadius: "8px",
      color: "#16803d",
      fontSize: "15px",
      fontWeight: 800,
    }}
  >
    ⓘ
  </span>

  <span>
    Minimum withdrawal amount is{" "}
    <strong style={{ color: "#15803d", fontSize: "14px", fontWeight: 800 }}>
      $10
    </strong>
  </span>
</div>

                      <div className="hp-withdraw-security">
                        <label className="hp-withdraw-label">
                          <Lock
                            size={11}
                            style={{
                              display: "inline",
                              marginRight: 5,
                              verticalAlign: "middle"
                            }}
                          />
                          Transaction Password
                        </label>

                        <div className="hp-withdraw-password-wrap">
                          <span className="hp-withdraw-password-icon">
                            <Lock size={15} />
                          </span>

                          <input
                            type={showPassword ? "text" : "password"}
                            autoComplete="new-password"
                            placeholder="Enter Transaction Password"
                            className="hp-withdraw-password"
                            value={transactionPassword}
                            onChange={(event) =>
                              setTransactionPassword(event.target.value)
                            }
                            disabled={loading}
                          />

                          <button
                            type="button"
                            onClick={() =>
                              setShowPassword((previous) => !previous)
                            }
                            className="hp-withdraw-eye"
                            aria-label={
                              showPassword
                                ? "Hide password"
                                : "Show password"
                            }
                          >
                            {showPassword ? (
                              <EyeOff size={16} />
                            ) : (
                              <Eye size={16} />
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
                
                <div className="hp-withdraw-footer">
                  {isLeader ? (
                    <button
                      type="button"
                      onClick={onClose}
                      className="hp-withdraw-btn hp-withdraw-btn-cancel"
                      style={{ width: "100%" }}
                    >
                      Cancel
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={onClose}
                        className="hp-withdraw-btn hp-withdraw-btn-cancel"
                        disabled={loading}
                      >
                        Cancel
                      </button>

                      <button
                        type="button"
                        onClick={handlePreWithdrawCheck}
                        disabled={loading}
                        className="hp-withdraw-btn hp-withdraw-btn-submit"
                      >
                        {loading ? (
                          <>
                            <LoaderCircle size={15} />
                            Checking...
                          </>
                        ) : (
                          <>
                            Withdraw Funds
                            <ArrowRight size={15} />
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {successOpen && (
        <SuccessModal
          isOpen={successOpen}
          onClose={closeSuccess}
          type="withdrawal"
          userId={successData.userId}
          userName={successData.userName}
          amount={successData.amount}
          source={successData.source}
        />
      )}

      {messageModal.open && (
        <MessageModal
          isOpen={messageModal.open}
          title={messageModal.title}
          message={messageModal.message}
          type={messageModal.type}
          onClose={() =>
            setMessageModal((previous) => ({
              ...previous,
              open: false
            }))
          }
        />
      )}
    </>
  );
};

export default WithdrawalModal;
