
import React from "react";

const TelegramButton = () => {
  return (
    <>
      <style>{`
        @keyframes telegramGlow {
          0%, 100% {
            box-shadow: 0 8px 24px rgba(8, 125, 77, 0.18);
          }
          50% {
            box-shadow: 0 10px 30px rgba(8, 125, 77, 0.38);
          }
        }

        @keyframes telegramShine {
          0% { transform: translateX(-150%) skewX(-20deg); }
          55%, 100% { transform: translateX(350%) skewX(-20deg); }
        }

        .hp-telegram-btn {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          width: 100%;
          padding: 17px 19px;
          overflow: hidden;
          border: 1px solid rgba(245, 217, 138, 0.35);
          border-radius: 16px;
          background: linear-gradient(110deg, #064c35, #087d4d 60%, #119366);
          color: white;
          text-decoration: none;
          animation: telegramGlow 3s ease-in-out infinite;
          transition: transform .25s ease, filter .25s ease;
          box-sizing: border-box;
        }

        .hp-telegram-btn::after {
          content: "";
          position: absolute;
          top: 0;
          left: 0;
          width: 28%;
          height: 100%;
          pointer-events: none;
          background: linear-gradient(
            90deg,
            transparent,
            rgba(255,255,255,.22),
            transparent
          );
          animation: telegramShine 4s ease-in-out infinite;
        }

        .hp-telegram-btn:hover {
          transform: translateY(-3px);
          filter: brightness(1.12);
        }

        .hp-telegram-icon {
          width: 45px;
          height: 45px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 13px;
          background: rgba(255,255,255,.14);
          border: 1px solid rgba(255,255,255,.18);
        }

        .hp-telegram-text {
          flex: 1;
          min-width: 0;
        }

        .hp-telegram-title {
          font-size: 14px;
          font-weight: 900;
          letter-spacing: .5px;
          line-height: 1.4;
        }

        .hp-telegram-subtitle {
          margin-top: 4px;
          color: #d8f3e3;
          font-size: 10px;
          font-weight: 600;
          line-height: 1.5;
        }

        .hp-telegram-join {
          flex-shrink: 0;
          padding: 10px 14px;
          border-radius: 10px;
          background: #f5d98a;
          color: #075b3d;
          font-size: 10px;
          font-weight: 950;
          letter-spacing: .6px;
        }

        @media (max-width: 420px) {
          .hp-telegram-btn {
            padding: 13px 11px;
            gap: 9px;
          }

          .hp-telegram-icon {
            width: 39px;
            height: 39px;
          }

          .hp-telegram-title {
            font-size: 12px;
          }

          .hp-telegram-subtitle {
            font-size: 9px;
          }

          .hp-telegram-join {
            padding: 9px 10px;
            font-size: 9px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .hp-telegram-btn {
            animation: none;
          }
          .hp-telegram-btn::after {
            animation: none;
          }
        }
      `}</style>

    <a
  href="https://t.me/helpingpoolsofficial"
  target="_blank"
  rel="noopener noreferrer"
        className="hp-telegram-btn"
        aria-label="Join Helping Pools official Telegram channel"
      >
        <div className="hp-telegram-icon">
          <svg
            width="25"
            height="25"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M21.8 3.6 18.6 20c-.2 1.2-.9 1.5-1.8.9l-5-3.7-2.4 2.3c-.3.3-.6.6-1.2.6l.4-5.1 9.3-8.4c.4-.4-.1-.6-.6-.2L5.8 13.7.9 12.2c-1.1-.4-1.1-1.1.2-1.6L20.2 3c.9-.3 1.7.2 1.6.6Z" />
          </svg>
        </div>

        <div className="hp-telegram-text">
          <div className="hp-telegram-title">
            JOIN OUR TELEGRAM
          </div>
         
        </div>

        <div className="hp-telegram-join">
          JOIN NOW ↗
        </div>
      </a>
    </>
  );
};

export default TelegramButton;
