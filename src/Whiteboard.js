// Whiteboard.js
import React, { useRef, useState, useEffect } from "react";
import { Stage, Layer, Line, Rect, Circle, Text } from "react-konva";

function Whiteboard({ socket, roomId }) {
  const [tool, setTool] = useState("pen");
  const [lines, setLines] = useState([]);
  const [shapes, setShapes] = useState([]);
  const isDrawing = useRef(false);

  // --- Drawing Freehand Pen ---
  const handleMouseDown = (e) => {
    const pos = e.target.getStage().getPointerPosition();

    if (tool === "pen") {
      isDrawing.current = true;
      setLines((prev) => [...prev, { tool, points: [pos.x, pos.y] }]);
    } else if (tool === "rect" || tool === "circle" || tool === "note") {
      const id = Date.now();
      setShapes((prev) => [
        ...prev,
        { id, tool, x: pos.x, y: pos.y, text: "Note" },
      ]);
      if (socket) {
        socket.emit("whiteboard_update", {
          lines,
          shapes: [...shapes, { id, tool, x: pos.x, y: pos.y, text: "Note" }],
          room: roomId,
        });
      }
    }
  };

  const handleMouseMove = (e) => {
    if (!isDrawing.current) return;
    const stage = e.target.getStage();
    const point = stage.getPointerPosition();

    setLines((prevLines) => {
      const lastLine = prevLines[prevLines.length - 1];
      if (!lastLine) return prevLines;

      const newLine = {
        ...lastLine,
        points: [...lastLine.points, point.x, point.y],
      };

      const updated = [...prevLines.slice(0, -1), newLine];
      
      // broadcast to others
      if (socket) {
        socket.emit("whiteboard_update", {
          lines: updated,
          shapes,
          room: roomId,
        });
        
      }

      return updated;
    });
  };

  const handleMouseUp = () => {
    isDrawing.current = false;
  };

  // --- Actions ---
  const clearBoard = () => {
    setLines([]);
    setShapes([]);
    if (socket) {
      socket.emit("whiteboard_update", { lines: [], shapes: [], room: roomId });
    }
  };

  // --- Listen for updates ---
  useEffect(() => {
    if (!socket) return;

    socket.emit("join_whiteboard", { room: roomId });
    console.log("🖊️ Joined whiteboard", roomId);

    socket.on("whiteboard_update", (data) => {
       
        setLines(data.lines || []);
        setShapes(data.shapes || []);
      });
    return () => {
      socket.emit("leave_whiteboard", { room: roomId });
      socket.off("whiteboard_update");
    };
  }, [socket, roomId]);

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex gap-2 p-2 bg-slate-800 text-white">
        <button
          onClick={() => setTool("pen")}
          className="px-2 py-1 bg-sky-600 rounded"
        >
          ✏️ Pen
        </button>
        <button
          onClick={() => setTool("rect")}
          className="px-2 py-1 bg-sky-600 rounded"
        >
          ⬛ Rect
        </button>
        <button
          onClick={() => setTool("circle")}
          className="px-2 py-1 bg-sky-600 rounded"
        >
          ⚪ Circle
        </button>
        <button
          onClick={() => setTool("note")}
          className="px-2 py-1 bg-sky-600 rounded"
        >
          📝 Note
        </button>
        <button
          onClick={clearBoard}
          className="px-2 py-1 bg-red-600 rounded"
        >
          Clear
        </button>
      </div>

      {/* Canvas */}
      <Stage
        width={600} // fixed to match App.js container
        height={250} // matches h-64
        style={{ border: "2px solid red", background: "white" }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        className="bg-white flex-1"
      >
        <Layer>
          {lines.map((line, i) => (
            <Line
              key={i}
              points={line.points}
              stroke="black"
              strokeWidth={2}
              tension={0.5}
              lineCap="round"
            />
          ))}

          {shapes.map((s) => {
            if (s.tool === "rect")
              return (
                <Rect
                  key={s.id}
                  x={s.x}
                  y={s.y}
                  width={100}
                  height={60}
                  fill="lightblue"
                  stroke="blue"
                />
              );
            if (s.tool === "circle")
              return (
                <Circle
                  key={s.id}
                  x={s.x}
                  y={s.y}
                  radius={40}
                  fill="pink"
                  stroke="red"
                />
              );
            if (s.tool === "note")
              return (
                <Text
                  key={s.id}
                  x={s.x}
                  y={s.y}
                  text={s.text}
                  fontSize={16}
                  fill="black"
                  draggable
                />
              );
            return null;
          })}
        </Layer>
      </Stage>
    </div>
  );
}

export default Whiteboard;
