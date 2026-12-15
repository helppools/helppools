import React, { useEffect, useState, useCallback } from "react";
import api from "../../api/axios";
import {
  Wallet,
  RefreshCw,
  CalendarDays,
  User,
  Hash,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  Users,
  Clock,
} from "lucide-react";

const LIMIT = 10;

const AllWithdrawals = () => {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  const fetchWithdrawals = useCallback(async (silent = false) => {
    try {
      if (silent) setRefreshing(true);
      else setLoading(true);

      // Axios base URL already contains /api.
      const response = await api.get("/wallet/promo-demo-withdrawals");

      if (response.data?.success) {
        setRecords(Array.isArray(response.data.data) ? response.data.data : []);
        setPage(1);
        setError("");
      } else {
        setError(response.data?.message || "Unable to load withdrawal records.");
      }
    } catch (err) {
      console.error("All Withdrawals Error:", err);
      setError(
        err.response?.data?.message ||
        "Unable to load withdrawal records."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchWithdrawals();

    const timer = setInterval(() => {
      fetchWithdrawals(true);
    }, 30000);

    return () => clearInterval(timer);
  }, [fetchWithdrawals]);

  const totalPages = Math.max(1, Math.ceil(records.length / LIMIT));
  const start = (page - 1) * LIMIT;
  const visibleRecords = records.slice(start, start + LIMIT);

  const totalAmount = records.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  const formatDate = (date) => {
    if (!date) return "N/A";

    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) return "N/A";

    return parsed.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };


  return (
    <div className="min-h-screen bg-[#f5faf7] text-slate-800 p-3 sm:p-6">
      <div className="max-w-7xl mx-auto">

        {/* PAGE HEADER */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-7">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-green-100 border border-green-200 flex items-center justify-center">
              <Wallet size={25} className="text-green-700" />
            </div>

            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-green-950">
                All Withdrawals
              </h1>
              <p className="text-slate-500 text-xs mt-1">
                Withdrawal activity and records
              </p>
            </div>
          </div>

         
        </div>
 

        {/* RECORDS TABLE */}
        <div className="rounded-3xl bg-white border border-green-100 shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-green-100">
            <h2 className="font-black text-lg text-green-950">
              Withdrawal Records
            </h2>
            <p className="text-slate-400 text-xs mt-1">
              Member withdrawal activity
            </p>
          </div>

          {error ? (
            <div className="p-10 text-center">
              <p className="text-red-600 text-sm">{error}</p>
              <button
                onClick={() => fetchWithdrawals()}
                className="mt-3 text-green-700 text-xs font-bold underline"
              >
                Try Again
              </button>
            </div>
          ) : loading ? (
            <div className="py-20 text-center">
              <RefreshCw
                className="animate-spin mx-auto text-green-700 mb-3"
                size={30}
              />
              <p className="text-slate-500 text-xs font-bold">
                Loading Withdrawal Records...
              </p>
            </div>
          ) : records.length === 0 ? (
            <div className="py-20 text-center">
              <Wallet className="mx-auto text-green-300 mb-3" size={40} />
              <p className="text-slate-600 font-bold">
                No Withdrawal Records Found
              </p>
              <p className="text-slate-400 text-xs mt-2">
                Records will appear here when available.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left whitespace-nowrap">
                  <thead className="bg-[#f0f8f2] text-green-900 text-[10px] uppercase tracking-wider">
                    <tr>
                      <th className="p-4">Sr.</th>
                      <th className="p-4">Date</th>
                      <th className="p-4">Amount</th>
                      <th className="p-4">Member Name</th>
                      <th className="p-4">User ID</th>
                    </tr>
                  </thead>

                  <tbody>
                    {visibleRecords.map((item, index) => (
                      <tr
                        key={item._id || `${item.userId}-${start + index}`}
                        className="border-t border-green-50 hover:bg-green-50/60 transition"
                      >
                        <td className="p-4 text-slate-400 text-xs font-bold">
                          {start + index + 1}
                        </td>

                        <td className="p-4 text-slate-600 text-xs">
                          <div className="flex items-center gap-2">
                            <CalendarDays size={15} className="text-green-700" />
                            {formatDate(item.createdAt || item.date)}
                          </div>
                        </td>

                        <td className="p-4">
                          <span className="text-green-700 font-black text-sm">
                            ${Number(item.amount || 0).toFixed(2)}
                          </span>
                        </td>

                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            <div className="w-9 h-9 rounded-xl bg-green-100 flex items-center justify-center">
                              <User size={16} className="text-green-700" />
                            </div>
                            <span className="text-slate-800 text-xs font-bold">
                              {item.displayName || "Member"}
                            </span>
                          </div>
                        </td>

                        <td className="p-4">
                          <div className="flex items-center gap-2 text-green-800 font-black text-xs">
                            <Hash size={14} />
                            {item.userId ?? "N/A"}
                          </div>
                        </td>

                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* PAGINATION */}
              <div className="p-4 border-t border-green-100 flex flex-col sm:flex-row justify-between items-center gap-3">
                <p className="text-slate-500 text-xs">
                  Showing {start + 1} to{" "}
                  {Math.min(start + LIMIT, records.length)} of {records.length} records
                </p>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="p-2 rounded-xl bg-green-50 text-green-800 disabled:opacity-30"
                  >
                    <ChevronLeft size={18} />
                  </button>

                  <span className="text-sm font-black text-green-900">
                    {page} / {totalPages}
                  </span>

                  <button
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    className="p-2 rounded-xl bg-green-50 text-green-800 disabled:opacity-30"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="text-center mt-6 text-slate-400 text-[10px] font-bold uppercase tracking-widest">
          Helping Pools • All Withdrawals
        </div>
      </div>
    </div>
  );
};

export default AllWithdrawals;
