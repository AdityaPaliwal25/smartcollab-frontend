import React, { useEffect, useState, useRef } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import Whiteboard from "./Whiteboard";

const socket = io("http://127.0.0.1:8000", {
  transports: ["websocket", "polling"],
});

function App() {
  const [messages, setMessages] = useState([]);
  const [newMsg, setNewMsg] = useState("");
  const [loadingSend, setLoadingSend] = useState(false);
  const messagesEndRef = useRef(null);
  const [isClean, setIsClean] = useState(true);
  const [targetLang, setTargetLang] = useState("en"); // default English
  const localVideoRef = useRef(null);
const remoteVideoRef = useRef(null);
const pcRef = useRef(null);
const localStreamRef = useRef(null);
const [inCall, setInCall] = useState(false);
const [muted, setMuted] = useState(false);
const [videoOn, setVideoOn] = useState(true);
const roomId = "room-1"; // simple hardcoded room for testing

  useEffect(() => {
    // Listen for messages from backend
    socket.on("message", async (msg) => {
      let displayText = msg;
      let sentiment = null;

      // 🌍 Translate to user’s selected language
      if (targetLang !== "en") {
        try {
          const tres = await axios.post("http://127.0.0.1:8000/translate", {
            text: msg,
            target_lang: targetLang,
          });
          displayText = tres.data.translatedText || msg;
        } catch (err) {
          console.warn("Translation failed:", err);
        }
      }

      // 😊 Get sentiment
      try {
        const sres = await axios.post("http://127.0.0.1:8000/sentiment", {
          text: msg,
        });
        sentiment = sres.data.label;
      } catch (err) {
        console.warn("Sentiment failed:", err);
      }

      setMessages((prev) => [
        ...prev,
        { id: Date.now(), user: "Other", text: displayText, sentiment },
      ]);
    });

    return () => {
      socket.off("message");
    };
  }, [targetLang]);

  // Scroll to bottom when messages update
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    fetchMessages();
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // 1) Fetch existing messages
  const fetchMessages = async () => {
    try {
      const res = await axios.get("http://127.0.0.1:8000/messages");
      setMessages(res.data.messages || []);
    } catch (err) {
      console.error("Error fetching messages:", err);
    }
  };

  // 2) Send message with profanity + translation + sentiment
  const sendMessage = async () => {
    if (!newMsg.trim()) return;
    setLoadingSend(true);

    const textToSend = newMsg.trim();

    try {
      // 1️⃣ Profanity check
      const pres = await axios.post("http://127.0.0.1:8000/profanity", {
        text: textToSend,
      });
      if (!pres.data.clean) {
        alert("⚠️ Inappropriate language. Please edit.");
        setLoadingSend(false);
        return;
      }

      // 2️⃣ Translate to English before sending (so backend stays consistent)
      let finalText = textToSend;
      if (targetLang !== "en") {
        try {
          const tres = await axios.post("http://127.0.0.1:8000/translate", {
            text: textToSend,
            target_lang: "en",
          });
          finalText = tres.data.translatedText || textToSend;
        } catch (tErr) {
          console.warn("Translation failed:", tErr);
        }
      }

      // 3️⃣ Sentiment
      let sentiment = null;
      try {
        const sres = await axios.post("http://127.0.0.1:8000/sentiment", {
          text: finalText,
        });
        sentiment = sres.data.label;
      } catch (err) {
        console.warn("Sentiment failed:", err);
      }

      // 4️⃣ Emit via Socket.IO
      socket.emit("message", finalText);

      // 5️⃣ Add locally
      setMessages((prev) => [
        ...prev,
        { id: Date.now(), user: "Me", text: finalText, sentiment },
      ]);

      setNewMsg("");
    } catch (err) {
      console.error("Send failed:", err);
      alert("❌ Backend not running?");
    } finally {
      setLoadingSend(false);
    }
  };

  // Emoji for sentiment
  const sentimentEmoji = (s) => {
    if (!s) return null;
    const l = s.toLowerCase();
    if (l.includes("pos")) return "😊";
    if (l.includes("neg")) return "😡";
    return "😐";
  };

  const ensurePeerConnection = async () => {
    if (pcRef.current) return;
  
    // 1. get user media
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localStreamRef.current = stream;
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
  
    // 2. create RTCPeerConnection
    const pc = new RTCPeerConnection();
    pcRef.current = pc;
  
    // add local tracks
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
  
    // handle remote tracks
    pc.ontrack = (event) => {
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = event.streams[0];
    };
  
    // send ICE candidates to server
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit("candidate", { candidate: event.candidate, room: roomId });
      }
    };
  };
  
  // signaling listeners (install once)
  useEffect(() => {
    // when someone else joins the room, we create an offer
    socket.on("user-joined", async () => {
      try {
        await ensurePeerConnection();
        const offer = await pcRef.current.createOffer();
        await pcRef.current.setLocalDescription(offer);
        socket.emit("offer", { offer, room: roomId });
      } catch (e) {
        console.error("Error creating offer:", e);
      }
    });
  
    // when receiving an offer: set remote, create answer
    socket.on("offer", async (data) => {
      try {
        await ensurePeerConnection();
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(answer);
        socket.emit("answer", { answer, room: roomId });
      } catch (e) {
        console.error("Error handling offer:", e);
      }
    });
  
    // when receiving answer: set remote description
    socket.on("answer", async (data) => {
      try {
        if (!pcRef.current) return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.answer));
      } catch (e) {
        console.error("Error handling answer:", e);
      }
    });
  
    // when receiving a candidate: add it
    socket.on("candidate", async (data) => {
      try {
        if (!pcRef.current) return;
        await pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch (e) {
        console.warn("Failed to add candidate:", e);
      }
    });
  
    // remote left the room — clear remote video
    socket.on("user-left", () => {
      if (remoteVideoRef.current) {
        if (remoteVideoRef.current.srcObject) {
          remoteVideoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        }
        remoteVideoRef.current.srcObject = null;
      }
    });
  
    // cleanup when component unmounts
    return () => {
      socket.off("user-joined");
      socket.off("offer");
      socket.off("answer");
      socket.off("candidate");
      socket.off("user-left");
    };
  }, [socket]); // run once
  
  // start call: join room and create local pc (this triggers signaling when someone else is present)
  const startCall = async () => {
    try {
      await ensurePeerConnection();
      // tell server we joined: server will emit user-joined to everyone else
      socket.emit("join_room", { room: "room-1" });
      setInCall(true);
    } catch (e) {
      console.error("startCall error:", e);
      alert("Could not start call — check camera/mic permissions.");
    }
  };
  
  // end call: stop everything and close connection
  const endCall = () => {
    // stop local tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
  
    // stop remote
    if (remoteVideoRef.current && remoteVideoRef.current.srcObject) {
      remoteVideoRef.current.srcObject.getTracks().forEach((t) => t.stop());
      remoteVideoRef.current.srcObject = null;
    }
  
    // close pc
    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.close();
      } catch (e) {}
      pcRef.current = null;
    }
  
    // tell server we left (optional)
    try {
      socket.emit("leave_room", { room: roomId });
    } catch (e) {}
  
    setInCall(false);
  };
  
  // mute / unmute local audio
  const toggleMute = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !t.enabled;
      setMuted(!t.enabled);
    });
  };
  
  // toggle video
  const toggleVideo = () => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !t.enabled;
      setVideoOn(t.enabled);
    });
  };
  
  return (
    <div className="min-h-screen flex bg-gradient-to-b from-slate-900 to-slate-800 text-slate-100">
      {/* Sidebar */}
      <div className="w-1/5 p-4 bg-slate-900 border-r border-slate-700">
        <h1 className="text-2xl font-bold mb-2">SmartCollab</h1>
        <p className="text-sm text-slate-300">Light navy theme • Chat MVP</p>
        <div className="mt-6 space-y-2">
          <button className="w-full text-left px-3 py-2 rounded bg-slate-800/60 hover:bg-slate-700/60">
            Rooms
          </button>
          <button className="w-full text-left px-3 py-2 rounded bg-slate-800/60 hover:bg-slate-700/60">
            Contacts
          </button>
        </div>
      </div>

      {/* Chat Window */}
      <div className="flex-1 flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-700 bg-slate-900/60">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Team Chat</h2>
              <p className="text-sm text-slate-400">General • Everyone</p>
            </div>
            <div className="text-sm text-slate-400">Connected</div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-auto p-6">
          <div className="max-w-3xl mx-auto space-y-4">
            {messages.length === 0 && (
              <div className="text-center text-slate-400">
                No messages yet — say hi 👋
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start space-x-3 ${
                  msg.user === "Me" ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[70%] p-3 rounded-xl shadow ${
                    msg.user === "Me"
                      ? "bg-sky-700/90 text-white self-end"
                      : "bg-slate-800/70 text-slate-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs text-slate-300">{msg.user}</div>
                      <div className="mt-1 text-sm">{msg.text}</div>
                    </div>
                    {msg.sentiment && (
                      <div
                        title={`Sentiment: ${msg.sentiment}`}
                        className="ml-3 text-xl"
                      >
                        {sentimentEmoji(msg.sentiment)}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="px-6 py-4 border-t border-slate-700 bg-slate-900/60">
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            {/* Language select */}
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="p-2 border rounded text-black mb-2"
            >
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="hi">Hindi</option>
            </select>

            {/* Input */}
            <input
              type="text"
              value={newMsg}
              onChange={async (e) => {
                const value = e.target.value;
                setNewMsg(value);

                if (value.trim()) {
                  try {
                    const res = await axios.post(
                      "http://127.0.0.1:8000/profanity",
                      { text: value }
                    );
                    setIsClean(res.data.clean);
                  } catch (err) {
                    console.error("Profanity check failed:", err);
                    setIsClean(true);
                  }
                } else {
                  setIsClean(true);
                }
              }}
              placeholder="Type a message..."
              className={`flex-1 p-2 border rounded text-black ${
                isClean ? "border-gray-300" : "border-red-500 bg-red-100"
              }`}
            />
            {!isClean && (
              <p className="text-red-600 text-sm mt-1">
                ⚠️ Inappropriate language detected
              </p>
            )}

            {/* Send */}
            <button
              onClick={sendMessage}
              disabled={loadingSend}
              className="px-4 py-2 rounded-lg bg-gradient-to-b from-sky-600 to-sky-500 hover:from-sky-500 disabled:opacity-60"
            >
              {loadingSend ? "Sending..." : "Send"}
            </button>
          </div>
        </div>
      </div>

      {/* Right Panel */}
<div className="w-1/4 p-4 border-l border-slate-700 bg-slate-900/60 flex flex-col space-y-6">

{/* Video Call Section */}
<div>
  <h3 className="text-sm text-slate-300">Video Call</h3>

  <div className="flex flex-col space-y-3 mt-4">
    <video
      ref={localVideoRef}
      autoPlay
      muted
      playsInline
      className="w-full h-32 bg-black rounded-lg object-cover"
    />
    <video
      ref={remoteVideoRef}
      autoPlay
      playsInline
      className="w-full h-32 bg-black rounded-lg object-cover"
    />

    <div className="flex gap-2">
      {!inCall ? (
        <button onClick={startCall} className="px-3 py-2 bg-green-600 rounded-lg">
          Start Call
        </button>
      ) : (
        <button onClick={endCall} className="px-3 py-2 bg-red-600 rounded-lg">
          End Call
        </button>
      )}

      <button onClick={toggleMute} className="px-3 py-2 bg-yellow-500 rounded-lg">
        {muted ? "Unmute" : "Mute"}
      </button>

      <button onClick={toggleVideo} className="px-3 py-2 bg-blue-500 rounded-lg">
        {videoOn ? "Stop Video" : "Start Video"}
      </button>
    </div>

    <div className="text-xs mt-2">
      {inCall ? "In call (room: room-1)" : "Not in a call"}
    </div>
  </div>
</div>

{/* Whiteboard Section */}
<div className="flex-1">
  <h3 className="text-sm text-slate-300 mb-2">Whiteboard</h3>
  <div className="bg-white rounded-lg h-64 overflow-hidden">
  <Whiteboard socket={socket} roomId="room-1" />
  </div>
</div>
</div>
</div>
  );
}

export default App;
