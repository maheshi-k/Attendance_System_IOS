import { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import {
  checkAttendance,
  getSelfAttendance,
} from "../../services/attendance.service";
import { AttendanceSuccessPopup } from "../common/AttendanceSuccessPopup";
import { AttendanceErrorPopup } from "../common/AttendanceErrorPopup";
import { useAuth } from "../../context/AuthContext";
import type { SelfAttendance } from "../../types/attendance.types";

type QrScannerModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onAttendanceUpdated: React.Dispatch<React.SetStateAction<SelfAttendance>>;
};

interface SuccessState {
  isSuccess: true;
  status: "check-in" | "check-out";
  time: string;
}

interface ErrorState {
  isSuccess: false;
  errorMessage: string;
  canRetry: boolean;
}

type PopupState = SuccessState | ErrorState | null;

const formatAttendanceTime = (timeValue: string) => {
  if (!timeValue) {
    return "";
  }

  const trimmedValue = timeValue.trim();

  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(
    trimmedValue,
  );

  if (timeMatch) {
    const hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2]);

    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      return trimmedValue;
    }

    const period = hours >= 12 ? "PM" : "AM";
    const displayHours = hours % 12 || 12;

    return `${String(displayHours).padStart(2, "0")}:${String(minutes).padStart(
      2,
      "0",
    )} ${period}`;
  }

  // Fallback in case API returns a full datetime string.
  const parsedTime = new Date(trimmedValue);

  if (Number.isNaN(parsedTime.getTime())) {
    return trimmedValue;
  }

  return parsedTime.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

const extractQrToken = (value: string) => {
  try {
    const url = new URL(value);

    if (url.origin !== "https://attendance.justbooksalon.com") {
      return null;
    }

    return url.searchParams.get("token");
  } catch {
    return value.trim();
  }
};

function QrScannerModal({
  isOpen,
  onClose,
  onAttendanceUpdated,
}: QrScannerModalProps) {
  const [popupState, setPopupState] = useState<PopupState>(null);
  const [cameraError, setCameraError] = useState("");
  const [saving, setSaving] = useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannedRef = useRef(false);
  const scannerSessionRef = useRef(0);
  const submissionPendingRef = useRef(false);
  const { isAuthenticated } = useAuth();

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current;

    if (!scanner) {
      return;
    }

    scannerRef.current = null;

    try {
      await scanner.stop();
    } catch (error) {
      console.log("Scanner stop skipped:", error);
    }

    try {
      scanner.clear();
    } catch {
      // Ignore clear errors.
    }
  }, []);

  const handleScan = useCallback(
    async (qrToken: string) => {
      if (
        !qrToken.trim() ||
        scannedRef.current ||
        submissionPendingRef.current ||
        !isAuthenticated
      ) {
        return;
      }

      //const currentSession = scannerSessionRef.current;

      // Lock immediately, before any await.
      submissionPendingRef.current = true;
      scannedRef.current = true;
      setSaving(true);
      setPopupState(null);

      try {
        await stopScanner();
        const attendanceResult = await checkAttendance(qrToken.trim());
        const action = attendanceResult.data.action;
        const status = action === "CHECK_OUT" ? "check-out" : "check-in";

        const formattedTime = formatAttendanceTime(
          attendanceResult.client_time,
        );

        const confirmedAttendance = attendanceResult.data.attendance;

        // Update the parent from the confirmed backend result.
        onAttendanceUpdated((previous) => ({
          ...previous,
          today: confirmedAttendance,
        }));

        setPopupState({
          isSuccess: true,
          status,
          time: formattedTime,
        });

        // Refresh the full attendance data separately.
        try {
          const updatedAttendance = await getSelfAttendance();

          onAttendanceUpdated(updatedAttendance);
        } catch (refreshError) {
          console.error(
            "Attendance was recorded, but refresh failed:",
            refreshError,
          );
        }
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "Unable to mark attendance";

        // AuthContext handles expired sessions.
        if (errorMessage === "Your session has expired. Please log in again.") {
          return;
        }

        const isCheckoutTimeError =
          errorMessage.includes(
            "Minimum 4 hours are required before checkout",
          ) || errorMessage.includes("Attendance already completed for today");

        setPopupState({
          isSuccess: false,
          errorMessage,
          canRetry: !isCheckoutTimeError,
        });
      } finally {
        // Release only after the entire operation finishes.
        submissionPendingRef.current = false;
        setSaving(false);
      }
    },
    [onAttendanceUpdated, stopScanner, isAuthenticated],
  );

  const startScanner = useCallback(async () => {
    if (submissionPendingRef.current) {
      return;
    }
    const session = ++scannerSessionRef.current;

    try {
      setCameraError("");
      scannedRef.current = false;

      await stopScanner();

      if (session !== scannerSessionRef.current || !isOpen) {
        return;
      }

      const readerElement = document.getElementById("qr-reader");

      if (!readerElement) {
        console.error("qr-reader element not found");
        return;
      }

      const scanner = new Html5Qrcode("qr-reader");

      scannerRef.current = scanner;

      await scanner.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: {
            width: 250,
            height: 250,
          },
        },
        async (decodedText) => {
          if (
            scannedRef.current ||
            submissionPendingRef.current ||
            session !== scannerSessionRef.current
          ) {
            return;
          }

          const qrToken = extractQrToken(decodedText);

          if (!qrToken) {
            console.error("Invalid QR code:", decodedText);

            scannedRef.current = true;
            await stopScanner();

            setPopupState({
              isSuccess: false,
              errorMessage: "Invalid QR code. Please scan the Valid QR code.",
              canRetry: true,
            });

            return;
          }

          await handleScan(qrToken);

          // console.log("Scanned QR:", decodedText);
          // console.log("Extracted token:", qrToken);
        },
        () => {},
      );

      if (session !== scannerSessionRef.current || !isOpen) {
        if (scannerRef.current === scanner) {
          await stopScanner();
        } else {
          try {
            await scanner.stop();
          } catch {
            // Scanner may already be stopped.
          }

          try {
            scanner.clear();
          } catch {
            // Ignore cleanup errors.
          }
        }

        return;
      }
    } catch (error) {
      console.error("Camera error:", error);

      if (session !== scannerSessionRef.current) {
        return;
      }

      if (error instanceof DOMException) {
        switch (error.name) {
          case "NotAllowedError":
          case "PermissionDeniedError":
            setCameraError(
              "Camera access is required. Please allow camera permission in your browser and try again.",
            );
            break;

          case "NotFoundError":
            setCameraError("No camera was found on this device.");
            break;

          case "NotReadableError":
            setCameraError(
              "Your camera is currently being used by another application. Please close it and try again.",
            );
            break;

          case "OverconstrainedError":
            setCameraError(
              "The requested camera is not available. Please try again.",
            );
            break;

          case "SecurityError":
            setCameraError(
              "Camera access is blocked for security reasons. Please check your browser permissions.",
            );
            break;

          default:
            setCameraError(
              "Unable to access the camera. Please check your camera permissions and try again.",
            );
        }
      } else {
        setCameraError(
          "Unable to access the camera. Please check your camera permissions and try again.",
        );
      }
    }
  }, [handleScan, stopScanner, isOpen]);

  useEffect(() => {
    if (!isOpen || popupState !== null || saving) {
      return;
    }

    let cancelled = false;

    const initializeScanner = async () => {
      // Allow React to render the scanner container.
      await new Promise((resolve) => setTimeout(resolve, 100));

      if (cancelled) {
        return;
      }

      await startScanner();
    };

    void initializeScanner();

    return () => {
      cancelled = true;
      scannerSessionRef.current += 1;
      void stopScanner();
    };
  }, [isOpen, popupState, saving, startScanner, stopScanner]);

  const handleTryAgain = () => {
    if (submissionPendingRef.current) {
      return;
    }

    scannedRef.current = false;

    if (popupState !== null) {
      setPopupState(null);
    } else {
      void startScanner();
    }
  };

  const handleDone = () => {
    setPopupState(null);
    scannedRef.current = false;
    onClose();
  };

  if (!isOpen) {
    return null;
  }

  if (popupState?.isSuccess) {
    return (
      <AttendanceSuccessPopup
        status={popupState.status}
        time={popupState.time}
        onDone={handleDone}
      />
    );
  }

  if (popupState && !popupState.isSuccess) {
    return (
      <AttendanceErrorPopup
        errorMessage={popupState.errorMessage}
        buttonText={popupState.canRetry ? "Try Again" : "Done"}
        onAction={popupState.canRetry ? handleTryAgain : handleDone}
        onClose={handleDone}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/30 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-left shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-[#191c1d]">Scan QR Code</h3>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="text-sm font-semibold text-[#625e58] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Close
          </button>
        </div>

        <div id="qr-reader" className="mb-4 overflow-hidden rounded-lg" />

        {cameraError && (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-4 text-center">
            <p className="text-sm font-medium text-[#ba1a1a]">{cameraError}</p>

            <button
              type="button"
              onClick={handleTryAgain}
              className="mt-3 rounded-lg bg-[#5f950d] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#4d7d08]"
            >
              Try Again
            </button>
          </div>
        )}

        {saving && (
          <p className="mb-3 text-sm text-[#625e58]">Checking attendance...</p>
        )}

        {!cameraError && !saving && (
          <p className="text-center text-sm text-[#625e58]">
            Point your camera at the office QR code
          </p>
        )}
      </div>
    </div>
  );
}

export default QrScannerModal;
