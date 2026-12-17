
import React, { useEffect, useMemo, useState } from "react";
import api from "../../api/axios";
import {
  RefreshCw,
  Search,
  Users,
  Wallet,
  Gift,
  Eye,
  ChevronDown,
  ChevronUp
} from "lucide-react";

const YearEndingFastTrackProgress = () => {
  const [data, setData] = useState([]);
  const [summary, setSummary] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError("");

      const token = localStorage.getItem("adminToken");

      const res = await api.get(
        "/admin/year-ending-fast-track/progress",
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      if (res.data?.success) {
        setData(res.data.data || []);
        setSummary(res.data.summary || {});
      } else {
        setError("Unable to load offer report.");
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
        "Year Ending Fast Track API error."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const filtered = useMemo(() => {
    const value = search.toLowerCase().trim();

    return data.filter(user =>
      String(user.userId).includes(value) ||
      String(user.name).toLowerCase().includes(value)
    );
  }, [data, search]);

  const money = value =>
    `$${Number(value || 0).toFixed(2)}`;

  return (
    <div className="min-h-screen bg-slate-50 p-3 md:p-6 text-slate-800">

      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pt-8">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-emerald-700">
            Year Ending Fast Track
          </h1>

          <p className="text-xs text-slate-500 mt-1">
            17 December 2026 – 5 January 2027 | 20 Days
          </p>
        </div>

        <button
          onClick={fetchData}
          disabled={loading}
          className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold text-sm disabled:opacity-50"
        >
          <RefreshCw
            size={15}
            className={loading ? "animate-spin" : ""}
          />
          Refresh
        </button>
      </div>

      {/* SUMMARY CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">

        <div className="bg-white border rounded-xl p-4 shadow-sm">
          <Users className="text-blue-600 mb-2" size={22} />

          <p className="text-xs text-gray-500">
            Participants
          </p>

          <h2 className="text-2xl font-black">
            {summary.participants || 0}
          </h2>
        </div>

        <div className="bg-white border rounded-xl p-4 shadow-sm">
          <Gift className="text-emerald-600 mb-2" size={22} />

          <p className="text-xs text-gray-500">
            Qualifying Directs
          </p>

          <h2 className="text-2xl font-black">
            {summary.totalQualifyingDirects || 0}
          </h2>
        </div>

        <div className="bg-white border rounded-xl p-4 shadow-sm">
          <Wallet className="text-amber-600 mb-2" size={22} />

          <p className="text-xs text-gray-500">
            Total Fast Track Wallet Credit
          </p>

          <h2 className="text-2xl font-black text-emerald-700">
            {money(summary.totalPaid)}
          </h2>
        </div>

      </div>

      {/* SEARCH */}
      <div className="bg-white border rounded-xl p-3 mb-4">
        <div className="relative">
          <Search
            size={16}
            className="absolute left-3 top-3 text-gray-400"
          />

          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search User ID or Name..."
            className="w-full border rounded-lg pl-9 pr-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* ERROR */}
      {error && (
        <div className="bg-red-50 text-red-700 border border-red-200 p-4 rounded-lg mb-4">
          {error}
        </div>
      )}

      {/* MAIN TABLE */}
      <div className="bg-white border rounded-xl shadow-sm overflow-hidden">

        {loading ? (
          <div className="text-center py-12 text-gray-500">
            Loading offer report...
          </div>
        ) : (
          <div className="overflow-x-auto">

            <table className="min-w-[1450px] w-full text-sm text-left">

              <thead className="bg-slate-100 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="p-3">User ID</th>
                  <th className="p-3">Name / Role</th>
                  <th className="p-3 text-center">Directs</th>
                  <th className="p-3 text-center">Daily Income</th>
                  <th className="p-3 text-center">Days Paid</th>
                  <th className="p-3 text-center">Remaining</th>
                  <th className="p-3 text-right">Offer Total Credit</th>
                  <th className="p-3 text-right">Current Wallet</th>
                  <th className="p-3 text-center">History</th>
                </tr>
              </thead>

              <tbody>

                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan="9"
                      className="text-center p-8 text-gray-500"
                    >
                      No offer participants found.
                    </td>
                  </tr>
                ) : (
                  filtered.map(user => (
                    <React.Fragment key={user.userId}>

                      <tr className="border-t hover:bg-emerald-50/40">

                        <td className="p-3 font-black text-emerald-700">
                          #{user.userId}
                        </td>

                        <td className="p-3">
                          <div className="font-bold">
                            {user.name}
                          </div>

                          <div className="text-xs text-slate-500 capitalize">
                            {user.role}
                          </div>
                        </td>

                        <td className="p-3 text-center font-black">
                          {user.directCount}
                        </td>

                        <td className="p-3 text-center font-black text-emerald-700">
                          {money(user.dailyAmount)}
                        </td>

                        <td className="p-3 text-center">
                          <span className="font-bold">
                            {user.daysPaid}/20
                          </span>
                        </td>

                        <td className="p-3 text-center">
                          {user.remainingDays}
                        </td>

                        <td className="p-3 text-right font-black text-emerald-700">
                          {money(user.totalPaid)}
                        </td>

                        <td className="p-3 text-right font-black text-blue-700">
                          {money(user.walletBalance)}
                        </td>

                        <td className="p-3 text-center">
                          <button
                            onClick={() =>
                              setExpanded(
                                expanded === user.userId
                                  ? null
                                  : user.userId
                              )
                            }
                            className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-700 px-3 py-1.5 rounded-md font-bold text-xs"
                          >
                            <Eye size={13} />
                            {expanded === user.userId ? "Hide" : "View"}

                            {expanded === user.userId
                              ? <ChevronUp size={13} />
                              : <ChevronDown size={13} />
                            }
                          </button>
                        </td>

                      </tr>

                      {/* EXPANDED PAYMENT HISTORY */}
                      {expanded === user.userId && (
                        <tr className="bg-slate-50">

                          <td colSpan="9" className="p-4">

                            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                              <h3 className="font-black text-slate-700">
                                Payment History — #{user.userId}
                              </h3>

                              <div className="text-xs text-emerald-700 font-bold">
                                Total Offer Credit: {money(user.totalPaid)}
                              </div>
                            </div>

                            {user.payments.length === 0 ? (
                              <p className="text-sm text-gray-500">
                                No payments recorded yet.
                              </p>
                            ) : (

                              <div className="overflow-x-auto">

                                <table className="w-full min-w-[1050px] text-xs">

                                  <thead>
                                    <tr className="bg-white text-slate-500 uppercase">
                                      <th className="p-3 text-left">Date</th>
                                      <th className="p-3 text-center">Directs</th>
                                      <th className="p-3 text-center">Daily Credit</th>
                                      <th className="p-3 text-center">Wallet After Credit</th>
                                      <th className="p-3 text-center">Transaction Status</th>
                                      <th className="p-3 text-center">Payment Status</th>
                                      <th className="p-3 text-left">Transaction ID</th>
                                    </tr>
                                  </thead>

                                  <tbody>
                                    {user.payments.map((payment, index) => (
                                      <tr
                                        key={payment.transactionId || payment.dayKey || index}
                                        className="border-t bg-white"
                                      >

                                        <td className="p-3 font-semibold">
                                          {payment.dayKey}
                                        </td>

                                        <td className="p-3 text-center font-bold">
                                          {payment.directCount}
                                        </td>

                                        <td className="p-3 text-center font-black text-emerald-700">
                                          {money(payment.amount)}
                                        </td>

                                        <td className="p-3 text-center font-bold text-blue-700">
                                          {payment.walletBalanceAfter === null
                                            ? "Not available"
                                            : money(payment.walletBalanceAfter)}
                                        </td>

                                        <td className="p-3 text-center">
                                          <span className={
                                            payment.transactionStatus === "completed"
                                              ? "text-emerald-700 font-bold"
                                              : "text-red-600 font-bold"
                                          }>
                                            {payment.transactionStatus}
                                          </span>
                                        </td>

                                        <td className="p-3 text-center">
                                          <span className="text-emerald-700 font-bold">
                                            {payment.status}
                                          </span>
                                        </td>

                                        <td className="p-3 text-left font-mono text-slate-500">
                                          {payment.transactionId
                                            ? String(payment.transactionId)
                                            : "N/A"}
                                        </td>

                                      </tr>
                                    ))}
                                  </tbody>

                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}

                    </React.Fragment>
                  ))
                )}

              </tbody>
            </table>
          </div>
        )}

      </div>

      <p className="text-xs text-slate-400 mt-4">
        Offer payments are shown from saved Fast Track payment records
        and their linked transactions. Current Wallet is the user's
        overall wallet balance, not only this offer's credit.
      </p>

    </div>
  );
};

export default YearEndingFastTrackProgress;
