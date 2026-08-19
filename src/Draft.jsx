import React, { useState, useEffect, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from './supabaseClient';

// Player colors: Player 1 = Red, Player 2 = Blue
const PLAYER_COLORS = ['#ef4444', '#3b82f6'];

const BOARD_SIZE = 10; // 10x10 board

function isDarkSquare(r, c) {
  return (r + c) % 2 === 1;
}

function isValidUuid(val) {
  if (!val || val === 'undefined' || val === 'null' || typeof val !== 'string') {
    return false;
  }
  return val.trim().length > 10;
}

// Top 4 rows (0-3) dark squares = 20 squares
const TOP_20_DARK_SQUARES = [];
for (let r = 0; r < 4; r++) {
  for (let c = 0; c < BOARD_SIZE; c++) {
    if (isDarkSquare(r, c)) TOP_20_DARK_SQUARES.push({ r, c });
  }
}

// Bottom 4 rows (6-9) dark squares = 20 squares
const BOTTOM_20_DARK_SQUARES = [];
for (let r = 6; r < BOARD_SIZE; r++) {
  for (let c = 0; c < BOARD_SIZE; c++) {
    if (isDarkSquare(r, c)) BOTTOM_20_DARK_SQUARES.push({ r, c });
  }
}

const TURN_TIME = 30; // seconds

// Helper: create 40 local demo pieces (20 red, 20 blue)
function createLocalDemoCheckersItems() {
  const items = [];

  BOTTOM_20_DARK_SQUARES.forEach((pos, idx) => {
    items.push({
      id: `local_red_${idx + 1}`,
      name: `Red Checker ${idx + 1}`,
      category: 'Checkers',
      piece_type: 'man',
      board_row: pos.r,
      board_col: pos.c,
      drafted_by: 'local_p1',
      is_drafted: true,
      is_captured: false,
    });
  });

  TOP_20_DARK_SQUARES.forEach((pos, idx) => {
    items.push({
      id: `local_blue_${idx + 1}`,
      name: `Blue Checker ${idx + 1}`,
      category: 'Checkers',
      piece_type: 'man',
      board_row: pos.r,
      board_col: pos.c,
      drafted_by: 'local_p2',
      is_drafted: true,
      is_captured: false,
    });
  });

  return items;
}

// Determine if a piece belongs to Player 1 (Red)
function isPlayer1Piece(piece, p1Id, p2Id) {
  if (!piece) return true;
  if (p1Id && piece.drafted_by === p1Id) return true;
  if (p2Id && piece.drafted_by === p2Id) return false;
  return piece.board_row >= BOARD_SIZE / 2;
}

function getPieceInfo(piece, p1Id, p2Id) {
  if (!piece) return null;
  const isP1 = isPlayer1Piece(piece, p1Id, p2Id);
  const isKing = piece.piece_type === 'king';

  if (isP1) {
    return { symbol: isKing ? '👑' : '🔴', color: '#ef4444', name: 'Red Checker', isP1: true };
  } else {
    return { symbol: isKing ? '👑' : '🔵', color: '#3b82f6', name: 'Blue Checker', isP1: false };
  }
}

/**
 * Calculate all valid moves for a piece.
 * International Draughts rules:
 * - Men: move forward one square diagonally; capture forward or backward.
 * - Kings: slide any distance along diagonals (like a bishop); can capture by jumping over an enemy piece and landing on any empty square beyond it.
 */
function getValidMovesForPiece(piece, grid, p1Id, p2Id) {
  if (!piece || piece.is_captured || piece.board_row < 0 || piece.board_col < 0) return [];

  const r = piece.board_row;
  const c = piece.board_col;
  const isP1 = isPlayer1Piece(piece, p1Id, p2Id);
  const isKing = piece.piece_type === 'king';

  const moves = [];

  // Helper to add a non-capture move if target is empty
  const addSlideMove = (tr, tc) => {
    if (tr >= 0 && tr < BOARD_SIZE && tc >= 0 && tc < BOARD_SIZE && isDarkSquare(tr, tc) && !grid[tr][tc]) {
      moves.push({ r: tr, c: tc, isJump: false, capturedPiece: null });
      return true; // continue sliding
    }
    return false;
  };

  // Helper to add a capture move (jump over enemy piece to empty square)
  const addCaptureMove = (tr, tc, captured) => {
    if (tr >= 0 && tr < BOARD_SIZE && tc >= 0 && tc < BOARD_SIZE && isDarkSquare(tr, tc) && !grid[tr][tc]) {
      moves.push({ r: tr, c: tc, isJump: true, capturedPiece: captured });
    }
  };

  if (!isKing) {
    // ---- MEN ----
    // Non-capture moves: forward only (1 step)
    const forwardDir = isP1 ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = r + forwardDir;
      const nc = c + dc;
      addSlideMove(nr, nc);
    }

    // Capture moves: forward or backward (1 step jump over adjacent enemy)
    const captureDirs = [-1, 1]; // both directions
    for (const dr of captureDirs) {
      for (const dc of [-1, 1]) {
        const midR = r + dr;
        const midC = c + dc;
        const landR = r + dr * 2;
        const landC = c + dc * 2;

        if (midR >= 0 && midR < BOARD_SIZE && midC >= 0 && midC < BOARD_SIZE && isDarkSquare(midR, midC)) {
          const midPiece = grid[midR][midC];
          if (midPiece && !midPiece.is_captured) {
            const isEnemy = isPlayer1Piece(midPiece, p1Id, p2Id) !== isP1;
            if (isEnemy) {
              addCaptureMove(landR, landC, midPiece);
            }
          }
        }
      }
    }
  } else {
    // ---- KING (Flying King) ----
    const directions = [
      { dr: -1, dc: -1 },
      { dr: -1, dc: 1 },
      { dr: 1, dc: -1 },
      { dr: 1, dc: 1 },
    ];

    for (const { dr, dc } of directions) {
      let stepR = r + dr;
      let stepC = c + dc;
      let foundEnemy = null;
      let foundEnemyRow = -1;
      let foundEnemyCol = -1;

      // Slide until we hit a piece or board edge
      while (stepR >= 0 && stepR < BOARD_SIZE && stepC >= 0 && stepC < BOARD_SIZE && isDarkSquare(stepR, stepC)) {
        const occupant = grid[stepR][stepC];
        if (!occupant) {
          // Empty square: valid slide move (if no enemy encountered yet)
          if (!foundEnemy) {
            moves.push({ r: stepR, c: stepC, isJump: false, capturedPiece: null });
          }
        } else if (!occupant.is_captured) {
          const isEnemy = isPlayer1Piece(occupant, p1Id, p2Id) !== isP1;
          if (isEnemy) {
            // Found first enemy piece; from now on, we can only capture, not slide.
            foundEnemy = occupant;
            foundEnemyRow = stepR;
            foundEnemyCol = stepC;
            break; // We stop scanning; capture moves will be generated later from beyond this enemy.
          } else {
            // Own piece blocks the line entirely.
            break;
          }
        }
        stepR += dr;
        stepC += dc;
      }

      // If we found an enemy, generate all possible capture landings beyond it.
      if (foundEnemy) {
        let landR = foundEnemyRow + dr;
        let landC = foundEnemyCol + dc;
        while (landR >= 0 && landR < BOARD_SIZE && landC >= 0 && landC < BOARD_SIZE && isDarkSquare(landR, landC)) {
          if (!grid[landR][landC]) {
            moves.push({ r: landR, c: landC, isJump: true, capturedPiece: foundEnemy });
          } else {
            // If there's another piece, we can't land there (occupied). Stop scanning for captures along this line.
            break;
          }
          landR += dr;
          landC += dc;
        }
      }
    }
  }

  return moves;
}

export default function Draft({ code: propCode, currentPlayerId: propPlayerId }) {
  // Resolve code and player ID safely
  let params = {};
  try {
    params = useParams() || {};
  } catch (e) {
    params = {};
  }

  const code = propCode || params.code || params.roomCode || params.id || (() => {
    try {
      const parts = window.location.pathname.split('/').filter(Boolean);
      return parts.length > 0 ? parts[parts.length - 1] : 'DEMO';
    } catch (e) {
      return 'DEMO';
    }
  })();

  const rawPlayerId = propPlayerId || localStorage.getItem('playerId');
  const currentPlayerId = isValidUuid(rawPlayerId) ? rawPlayerId : 'local_p1';

  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [timeLeft, setTimeLeft] = useState(TURN_TIME);
  const [isDemoMode, setIsDemoMode] = useState(false);

  const [selectedPiece, setSelectedPiece] = useState(null);
  const [chainJumpPieceId, setChainJumpPieceId] = useState(null);
  const [captureNotice, setCaptureNotice] = useState(null);
  const [captureLogs, setCaptureLogs] = useState([]);

  const startLocalDemoMode = () => {
    setIsDemoMode(true);
    setLoading(false);
    setError(null);
    setRoom({ id: 'demo_room', room_code: code || 'DEMO', status: 'drafting', current_turn_index: 0 });
    setPlayers([
      { id: 'local_p1', display_name: 'Player 1 (Red)', draft_order: 0, is_host: true },
      { id: 'local_p2', display_name: 'Player 2 (Blue)', draft_order: 1, is_host: false },
    ]);
    setItems(createLocalDemoCheckersItems());
  };

  useEffect(() => {
    let isMounted = true;

    const fetchData = async () => {
      try {
        if (!isMounted) return;
        setLoading(true);
        setError(null);

        if (!supabase) {
          startLocalDemoMode();
          return;
        }

        if (!code) {
          setError('No room code provided.');
          setLoading(false);
          return;
        }

        const roomCodeQuery = code.trim();
        let roomData = null;

        const { data: roomByCode } = await supabase
          .from('rooms')
          .select('*')
          .eq('room_code', roomCodeQuery)
          .maybeSingle();

        if (roomByCode) {
          roomData = roomByCode;
        } else if (isValidUuid(roomCodeQuery)) {
          const { data: roomById } = await supabase
            .from('rooms')
            .select('*')
            .eq('id', roomCodeQuery)
            .maybeSingle();
          if (roomById) roomData = roomById;
        }

        if (!roomData) {
          if (isMounted) {
            setError(`Room "${code}" not found.`);
            setLoading(false);
          }
          return;
        }

        if (isMounted) setRoom(roomData);

        const { data: playersData, error: playersError } = await supabase
          .from('players')
          .select('*')
          .eq('room_id', roomData.id)
          .order('draft_order');

        if (playersError) throw playersError;

        const safePlayers = playersData || [];
        if (isMounted) setPlayers(safePlayers);

        const p1 = safePlayers[0];
        const p2 = safePlayers[1] || safePlayers[0];

        const { data: itemsData, error: itemsError } = await supabase
          .from('items')
          .select('*')
          .eq('room_id', roomData.id)
          .order('name');

        if (itemsError) throw itemsError;

        let activeItems = itemsData || [];

        if (activeItems.length !== 40 && p1) {
          await supabase.from('items').delete().eq('room_id', roomData.id);

          const newPieces = [];
          BOTTOM_20_DARK_SQUARES.forEach((pos, idx) => {
            newPieces.push({
              room_id: roomData.id,
              name: `Red Checker ${idx + 1}`,
              category: 'Checkers',
              piece_type: 'man',
              board_row: pos.r,
              board_col: pos.c,
              drafted_by: p1.id,
              is_drafted: true,
              is_captured: false,
            });
          });

          TOP_20_DARK_SQUARES.forEach((pos, idx) => {
            newPieces.push({
              room_id: roomData.id,
              name: `Blue Checker ${idx + 1}`,
              category: 'Checkers',
              piece_type: 'man',
              board_row: pos.r,
              board_col: pos.c,
              drafted_by: p2?.id || p1.id,
              is_drafted: true,
              is_captured: false,
            });
          });

          const { data: seeded } = await supabase.from('items').insert(newPieces).select();
          if (seeded && seeded.length > 0) activeItems = seeded;
          await supabase.from('rooms').update({ status: 'drafting', current_turn_index: 0 }).eq('id', roomData.id);
          roomData.status = 'drafting';
          if (isMounted) setRoom({ ...roomData, status: 'drafting' });
        }

        const sanitizedItems = (activeItems || []).map((item, idx) => {
          if (!item) return null;

          let owner = p1;
          let darkPos = BOTTOM_20_DARK_SQUARES[idx % BOTTOM_20_DARK_SQUARES.length];

          if (idx >= 20) {
            owner = p2;
            darkPos = TOP_20_DARK_SQUARES[(idx - 20) % TOP_20_DARK_SQUARES.length];
          }

          const isCaptured = Boolean(
            item.is_captured || item.board_row < 0 || item.board_col < 0 || item.board_row === null || item.board_col === null
          );

          let bRow = -1;
          let bCol = -1;

          if (!isCaptured) {
            const valid = item.board_row !== null && item.board_col !== null &&
                           item.board_row >= 0 && item.board_row < BOARD_SIZE &&
                           item.board_col >= 0 && item.board_col < BOARD_SIZE &&
                           isDarkSquare(item.board_row, item.board_col);
            bRow = valid ? item.board_row : darkPos.r;
            bCol = valid ? item.board_col : darkPos.c;
          }

          return {
            ...item,
            board_row: bRow,
            board_col: bCol,
            drafted_by: isValidUuid(item.drafted_by) ? item.drafted_by : owner?.id,
            is_drafted: true,
            is_captured: isCaptured,
            piece_type: item.piece_type || 'man',
          };
        }).filter(Boolean);

        if (isMounted) {
          setItems(sanitizedItems);
          setLoading(false);
        }
      } catch (err) {
        if (isMounted) {
          console.warn('fetchData warning:', err);
          setError(err.message || 'Error loading database match.');
          setLoading(false);
        }
      }
    };

    fetchData();

    if (!code || !supabase) return;

    if (!room?.id) return;

    const roomChannel = supabase
      .channel(`room-${code}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms' },
        (payload) => {
          if (payload.new && (payload.new.room_code === code || payload.new.id === code)) {
            setRoom(payload.new);
          }
        }
      )
      .subscribe();

    const itemsChannel = supabase
      .channel(`items-${code}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'items', filter: `room_id=eq.${room.id}` },
        () => fetchData()
      )
      .subscribe();

    const playersChannel = supabase
      .channel(`players-${code}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${room.id}` },
        () => fetchData()
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(roomChannel);
      supabase.removeChannel(itemsChannel);
      supabase.removeChannel(playersChannel);
    };
  }, [code, room?.id]);

  useEffect(() => {
    if (!room || room.status === 'finished') return;

    if (timeLeft <= 0) {
      passTurnOnTimeout();
      return;
    }

    const timer = setInterval(() => setTimeLeft((prev) => prev - 1), 1000);
    return () => clearInterval(timer);
  }, [timeLeft, room?.status, room?.current_turn_index]);

  useEffect(() => {
    setTimeLeft(TURN_TIME);
    setSelectedPiece(null);
    setChainJumpPieceId(null);
  }, [room?.current_turn_index]);

  const getCurrentPlayer = () => {
    if (!room || !players || !players.length) return null;
    const turnIndex = (room.current_turn_index || 0) % players.length;
    return players.find((p) => p.draft_order === turnIndex) || players[turnIndex] || null;
  };

  const activePlayer = getCurrentPlayer();
  const effectivePlayerId = currentPlayerId || activePlayer?.id;

  const isMyTurn = () => {
    if (isDemoMode) return true;
    if (!activePlayer) return false;
    if (!currentPlayerId) return true;
    return activePlayer.id === currentPlayerId;
  };

  const p1 = players[0];
  const p2 = players[1];

  const boardGrid = useMemo(() => {
    const grid = Array(BOARD_SIZE).fill(null).map(() => Array(BOARD_SIZE).fill(null));

    (items || []).forEach((item) => {
      if (item && !item.is_captured && item.board_row >= 0 && item.board_row < BOARD_SIZE &&
          item.board_col >= 0 && item.board_col < BOARD_SIZE) {
        const isP1 = isPlayer1Piece(item, p1?.id, p2?.id);
        grid[item.board_row][item.board_col] = {
          ...item,
          playerColor: isP1 ? PLAYER_COLORS[0] : PLAYER_COLORS[1],
          isP1,
        };
      }
    });

    return grid;
  }, [items, players, p1?.id, p2?.id]);

  const validMoves = useMemo(() => {
    if (!selectedPiece) return [];
    return getValidMovesForPiece(selectedPiece, boardGrid, p1?.id, p2?.id);
  }, [selectedPiece, boardGrid, room?.current_turn_index, p1?.id, p2?.id]);

  const handlePieceClick = (piece) => {
    if (!isMyTurn()) return;

    const isP1 = isPlayer1Piece(piece, p1?.id, p2?.id);
    const myIsP1 = (effectivePlayerId === p1?.id) || (activePlayer?.id === p1?.id);

    if (isP1 !== myIsP1 && !isDemoMode) return;
    if (chainJumpPieceId && piece.id !== chainJumpPieceId) return;

    if (selectedPiece && selectedPiece.id === piece.id) {
      if (!chainJumpPieceId) setSelectedPiece(null);
    } else {
      setSelectedPiece(piece);
    }
  };

  const handleCellClick = async (targetR, targetC) => {
    if (!selectedPiece) return;

    const move = validMoves.find((m) => m.r === targetR && m.c === targetC);
    if (!move) return;

    const myIsP1 = (effectivePlayerId === p1?.id) || (activePlayer?.id === p1?.id);

    let newType = selectedPiece.piece_type;
    if ((myIsP1 && targetR === 0) || (!myIsP1 && targetR === BOARD_SIZE - 1)) {
      newType = 'king';
    }

    const deltaR = Math.abs(targetR - selectedPiece.board_row);
    const deltaC = Math.abs(targetC - selectedPiece.board_col);
    const isJumpMove = move.isJump;

    let capturedPiece = move.capturedPiece;

    // Optimistic local update
    setItems((prevItems) =>
      prevItems.map((i) => {
        if (!i) return i;
        if (i.id === selectedPiece.id) {
          return { ...i, board_row: targetR, board_col: targetC, piece_type: newType };
        }
        if (isJumpMove && capturedPiece && i.id === capturedPiece.id) {
          return { ...i, is_captured: true, board_row: -1, board_col: -1 };
        }
        return i;
      })
    );

    // Update Supabase
    if (!isDemoMode && supabase && isValidUuid(selectedPiece.id)) {
      await supabase
        .from('items')
        .update({ board_row: targetR, board_col: targetC, piece_type: newType })
        .eq('id', selectedPiece.id);

      if (isJumpMove && capturedPiece && isValidUuid(capturedPiece.id)) {
        await supabase
          .from('items')
          .update({ is_captured: true, board_row: -1, board_col: -1 })
          .eq('id', capturedPiece.id);
      }
    }

    // Capture notification
    if (isJumpMove && capturedPiece) {
      const capturerName = activePlayer?.display_name || 'Player';
      const enemyInfo = getPieceInfo(capturedPiece, p1?.id, p2?.id);
      setCaptureNotice(`💥 JUMP CAPTURE! ${capturerName} captured a ${enemyInfo?.name || 'Checker'}!`);
      setCaptureLogs((prev) => [`⚡ ${new Date().toLocaleTimeString()} ${capturerName} captured ${enemyInfo?.name || 'Checker'}`, ...prev]);
      setTimeout(() => setCaptureNotice(null), 5000);

      // Check for multi-jump
      const updatedPiece = { ...selectedPiece, board_row: targetR, board_col: targetC, piece_type: newType };
      const tempGrid = boardGrid.map((row) => [...row]);
      tempGrid[selectedPiece.board_row][selectedPiece.board_col] = null;
      if (capturedPiece.board_row >= 0) tempGrid[capturedPiece.board_row][capturedPiece.board_col] = null;
      tempGrid[targetR][targetC] = updatedPiece;

      const chainMoves = getValidMovesForPiece(updatedPiece, tempGrid, p1?.id, p2?.id).filter((m) => m.isJump);
      if (chainMoves.length > 0) {
        setSelectedPiece(updatedPiece);
        setChainJumpPieceId(updatedPiece.id);
        return;
      }
    }

    // Advance turn
    const nextTurnIndex = (room?.current_turn_index || 0) + 1;
    setRoom((prev) => (prev ? { ...prev, current_turn_index: nextTurnIndex } : prev));

    if (!isDemoMode && supabase && isValidUuid(room?.id)) {
      await supabase.from('rooms').update({ current_turn_index: nextTurnIndex }).eq('id', room.id);
    }

    setSelectedPiece(null);
    setChainJumpPieceId(null);
  };

  const passTurnOnTimeout = async () => {
    if (!room) return;
    const nextTurnIndex = (room.current_turn_index || 0) + 1;
    setRoom((prev) => (prev ? { ...prev, current_turn_index: nextTurnIndex } : prev));

    if (!isDemoMode && supabase && isValidUuid(room?.id)) {
      await supabase.from('rooms').update({ current_turn_index: nextTurnIndex }).eq('id', room.id);
    }
  };

  // Loading / error screens
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <h2>♟️ Loading Checkers Game...</h2>
        <button onClick={startLocalDemoMode} style={{ padding: '12px 24px', background: '#22c55e', color: '#fff', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
          🎮 LAUNCH PLAYABLE CHECKERS GAME NOW
        </button>
      </div>
    );
  }

  if (error && !isDemoMode) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ background: '#1e293b', padding: '2rem', borderRadius: '12px', maxWidth: '500px', textAlign: 'center' }}>
          <h2 style={{ color: '#ef4444' }}>⚠️ Room Connection Status</h2>
          <p>{error}</p>
          <button onClick={startLocalDemoMode} style={{ padding: '10px 20px', background: '#22c55e', border: 'none', borderRadius: '8px', cursor: 'pointer' }}>
            🎮 LAUNCH PLAYABLE MATCH NOW
          </button>
        </div>
      </div>
    );
  }

  // Count pieces
  const p1Pieces = (items || []).filter((i) => i && isPlayer1Piece(i, p1?.id, p2?.id));
  const p2Pieces = (items || []).filter((i) => i && !isPlayer1Piece(i, p1?.id, p2?.id));

  const p1Remaining = p1Pieces.filter((i) => !i.is_captured && i.board_row >= 0);
  const p2Remaining = p2Pieces.filter((i) => !i.is_captured && i.board_row >= 0);

  const p1CapturedEnemies = p2Pieces.filter((i) => i.is_captured || i.board_row < 0);
  const p2CapturedEnemies = p1Pieces.filter((i) => i.is_captured || i.board_row < 0);

  // Game over screen
  if (room?.status === 'finished') {
    const winner = p1Remaining.length > p2Remaining.length ? p1 : p2;
    return (
      <div style={{ minHeight: '100vh', background: '#0f172a', color: '#fff', padding: '2rem' }}>
        <div style={{ maxWidth: '900px', margin: '0 auto' }}>
          <div style={{ background: '#2d1500', padding: '2rem', borderRadius: '16px', textAlign: 'center' }}>
            <h1 style={{ color: '#fef08a', fontSize: '2.8rem' }}>🏆 CHECKMATE & VICTORY! 🏆</h1>
            <h2 style={{ color: '#f59e0b' }}>Winner: {winner?.display_name || 'Player 1'}!</h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem', marginTop: '1.5rem' }}>
            <div style={{ background: '#fef2f2', color: '#1e293b', padding: '1.5rem', borderRadius: '12px' }}>
              <h3>🔴 {p1?.display_name || 'Player 1'}</h3>
              <p>Pieces Remaining: {p1Remaining.length} / 20</p>
              <p>Captures: {p1CapturedEnemies.length}</p>
            </div>
            <div style={{ background: '#eff6ff', color: '#1e293b', padding: '1.5rem', borderRadius: '12px' }}>
              <h3>🔵 {p2?.display_name || 'Player 2'}</h3>
              <p>Pieces Remaining: {p2Remaining.length} / 20</p>
              <p>Captures: {p2CapturedEnemies.length}</p>
            </div>
          </div>
          <h3 style={{ textAlign: 'center', marginTop: '1.5rem' }}>Final Board</h3>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${BOARD_SIZE}, 48px)`, border: '8px solid #3d2314', borderRadius: '8px' }}>
              {Array.from({ length: BOARD_SIZE * BOARD_SIZE }).map((_, idx) => {
                const r = Math.floor(idx / BOARD_SIZE);
                const c = idx % BOARD_SIZE;
                const piece = boardGrid[r][c];
                const info = getPieceInfo(piece, p1?.id, p2?.id);
                return (
                  <div key={`end-${r}-${c}`} style={{
                    width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '30px', background: isDarkSquare(r, c) ? '#4a2e1b' : '#f0d9b5',
                  }}>
                    {info && <span style={{ color: info.color }}>{info.symbol}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Active game screen
  const myTurn = isMyTurn();

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#0f172a', color: '#fff', padding: '1.5rem', fontFamily: 'sans-serif' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#3d2314', padding: '1rem 1.5rem', borderRadius: '12px', marginBottom: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, color: '#fef08a' }}>🔴 Live Checkers (10×10 International Draughts)</h2>
            <span style={{ color: '#d6d3d1', fontSize: '0.9rem' }}>Room Code: {code} {isDemoMode && '(Demo Mode)'}</span>
          </div>
          <div>
            {myTurn ? (
              <div style={{ color: '#4ade80', fontWeight: 'bold' }}>⚡ YOUR TURN! ({timeLeft}s)</div>
            ) : (
              <div style={{ color: '#fbbf24' }}>Waiting for {activePlayer?.display_name}... ({timeLeft}s)</div>
            )}
          </div>
        </div>

        {captureNotice && (
          <div style={{ background: '#dc2626', color: '#fff', padding: '14px', borderRadius: '10px', textAlign: 'center', fontWeight: 'bold', marginBottom: '1rem' }}>
            {captureNotice}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: '2rem' }}>
          {/* Scoreboard */}
          <div style={{ background: '#f8fafc', color: '#1e293b', padding: '1.2rem', borderRadius: '12px', height: 'fit-content' }}>
            <h3 style={{ marginTop: 0 }}>Match Status</h3>

            {/* Player 1 */}
            <div style={{ padding: '12px', borderRadius: '10px', marginBottom: '10px', background: activePlayer?.id === p1?.id ? '#fef2f2' : '#fff', borderLeft: '6px solid #ef4444' }}>
              <strong>🔴 {p1?.display_name || 'Player 1'}</strong>
              {activePlayer?.id === p1?.id && <span style={{ color: '#dc2626' }}> ← YOUR TURN</span>}
              <div>Army Left: <strong>{p1Remaining.length}</strong> / 20</div>
              <div>Captures: <strong>{p1CapturedEnemies.length}</strong></div>
              <div style={{ marginTop: '5px' }}>Captured Blue: {p1CapturedEnemies.map((_, i) => <span key={i}>🔵</span>)}</div>
            </div>

            {/* Player 2 */}
            <div style={{ padding: '12px', borderRadius: '10px', background: activePlayer?.id === p2?.id ? '#eff6ff' : '#fff', borderLeft: '6px solid #3b82f6' }}>
              <strong>🔵 {p2?.display_name || 'Player 2'}</strong>
              {activePlayer?.id === p2?.id && <span style={{ color: '#2563eb' }}> ← YOUR TURN</span>}
              <div>Army Left: <strong>{p2Remaining.length}</strong> / 20</div>
              <div>Captures: <strong>{p2CapturedEnemies.length}</strong></div>
              <div style={{ marginTop: '5px' }}>Captured Red: {p2CapturedEnemies.map((_, i) => <span key={i}>🔴</span>)}</div>
            </div>

            <div style={{ marginTop: '1rem', padding: '10px', background: '#fef3c7', borderRadius: '8px', fontSize: '0.85rem' }}>
              <strong>International Draughts Rules:</strong>
              <ul>
                <li>Men move forward one square, capture forward/backward.</li>
                <li>Kings fly across diagonals and capture from distance.</li>
                <li>Multi-jumps are supported.</li>
              </ul>
            </div>
          </div>

          {/* Board */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ marginBottom: '10px', fontWeight: 'bold', color: myTurn ? '#4ade80' : '#cbd5e1' }}>
              {chainJumpPieceId ? '⚡ MULTI-JUMP AVAILABLE!' :
                selectedPiece ? 'Selected piece. Click a green square to move/capture!' :
                myTurn ? '👉 Click one of YOUR pieces' :
                `Waiting for ${activePlayer?.display_name}...`}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${BOARD_SIZE}, 52px)`, border: '10px solid #3d2314', borderRadius: '8px', boxShadow: '0 12px 35px rgba(0,0,0,0.4)' }}>
              {Array.from({ length: BOARD_SIZE * BOARD_SIZE }).map((_, idx) => {
                const r = Math.floor(idx / BOARD_SIZE);
                const c = idx % BOARD_SIZE;
                const playable = isDarkSquare(r, c);
                const piece = boardGrid[r][c];
                const info = getPieceInfo(piece, p1?.id, p2?.id);

                const isSelected = selectedPiece && selectedPiece.board_row === r && selectedPiece.board_col === c;
                const moveOption = validMoves.find((m) => m.r === r && m.c === c);
                const isValidDestination = Boolean(moveOption);

                return (
                  <div
                    key={`cell-${r}-${c}`}
                    onClick={() => {
                      if (piece && piece.drafted_by === effectivePlayerId) handlePieceClick(piece);
                      else if (isValidDestination) handleCellClick(r, c);
                    }}
                    style={{
                      width: '52px', height: '52px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '30px', cursor: (isValidDestination || (piece && piece.drafted_by === effectivePlayerId && myTurn)) ? 'pointer' : 'default',
                      background: !playable ? '#f0d9b5' : isSelected ? '#fbbf24' : isValidDestination ? '#22c55e' : '#4a2e1b',
                      position: 'relative', userSelect: 'none',
                    }}
                  >
                    {info && <span style={{ color: info.color, transform: isSelected ? 'scale(1.25)' : 'scale(1)' }}>{info.symbol}</span>}
                    {!piece && isValidDestination && <span style={{ color: '#fff', opacity: 0.8 }}>🟢</span>}
                    {!playable && <span style={{ fontSize: '10px', color: '#d6c0a0' }}>•</span>}
                  </div>
                );
              })}
            </div>
            <p style={{ marginTop: '10px', color: '#94a3b8' }}>🟢 Green squares = valid move or jump target</p>
          </div>
        </div>
      </div>
    </div>
  );
}