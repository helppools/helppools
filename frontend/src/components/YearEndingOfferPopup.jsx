
import React from "react";

const YearEndingOfferPopup = ({ onClose }) => {
  return (
    <div className="fixed inset-0 bg-black/80 z-[9999] flex items-center justify-center p-4 backdrop-blur-sm">

      <div className="relative bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close offer"
          className="absolute top-3 right-3 z-10 bg-red-500 hover:bg-red-600 text-white w-9 h-9 rounded-full flex items-center justify-center font-bold text-lg shadow-lg transition"
        >
          ✕
        </button>

        {/* Year Ending Offer Image */}
        <img
          src="/offer.jpg"
          alt="Helping Pools Year Ending Offer 2026"
          className="block w-full max-h-[85vh] object-contain"
        />

      </div>
    </div>
  );
};

export default YearEndingOfferPopup;
