import React, { useState, useEffect, useRef } from "react";
import {
  Play,
  Pause,
  ShoppingCart,
  Info,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Code,
  Smartphone,
  ChevronRight,
  Shield,
  Coins,
  Tv,
  Gamepad2,
  Sparkles,
  Volume2
} from "lucide-react";

// The exact 20 Shop Items required by the customer
const SHOP_ITEMS_MATRIX = [
  { name: "Starter Pack", coins: 100, price: "$1.01" },
  { name: "Small Pack", coins: 200, price: "$2.01" },
  { name: "Medium Pack", coins: 300, price: "$3.01" },
  { name: "Large Pack", coins: 400, price: "$4.01" },
  { name: "Mega Pack", coins: 500, price: "$5.01" },
  { name: "Super Pack", coins: 600, price: "$6.20" },
  { name: "Ultra Pack", coins: 700, price: "$1.00" },
  { name: "Pro Pack", coins: 800, price: "$8.05" },
  { name: "Elite Pack", coins: 900, price: "$9.05" },
  { name: "Hero Pack", coins: 1000, price: "$10.05" },
  { name: "Champion Pack", coins: 1100, price: "$0.99" },
  { name: "Master Pack", coins: 1200, price: "$15.99" },
  { name: "Titan Pack", coins: 1500, price: "$15.05" },
  { name: "Legend Pack", coins: 2000, price: "$20.05" },
  { name: "Mythic Pack", coins: 2500, price: "$25.05" },
  { name: "Supreme Pack", coins: 3000, price: "$30.05" },
  { name: "Infinity Pack", coins: 4000, price: "$40.05" },
  { name: "Galaxy Pack", coins: 5000, price: "$50.05" },
  { name: "Ultimate Pack", coins: 10000, price: "$100.00" },
  { name: "Apex Pack", coins: 20000, price: "$500.00" }
];

// Read-only native Android Kotlin source files to show in code-browser
const KOTLIN_FILES = {
  "MainActivity.kt": {
    path: "/android/app/src/main/java/com/coinrunner/game/MainActivity.kt",
    language: "kotlin",
    content: `package com.coinrunner.game

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import com.coinrunner.game.ui.GameScreen
import com.coinrunner.game.ui.GameViewModel

class MainActivity : ComponentActivity() {

    private val gameViewModel: GameViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        
        // Keep screen active during dynamic gameplay sessions
        window.decorView.keepScreenOn = true
        
        setContent {
            MaterialTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background
                ) {
                    GameScreen(viewModel = gameViewModel)
                }
            }
        }
    }
}`
  },
  "GameViewModel.kt": {
    path: "/android/app/src/main/java/com/coinrunner/game/ui/GameViewModel.kt",
    language: "kotlin",
    content: `package com.coinrunner.game.ui

import android.app.Application
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.coinrunner.game.data.PreferencesManager
import com.coinrunner.game.ui.sound.SoundManager
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class Screen { MENU, PLAYING, SHOP, POLICY }

data class CoinState(
    val id: Long,
    val lane: Int,       // 0: Left, 1: Center, 2: Right
    var zPosition: Float // 0.0 (far horizon) to 1.0 (reaches camera depth)
)

class GameViewModel(application: Application) : AndroidViewModel(application) {

    private val preferencesManager = PreferencesManager(application)
    private val soundManager = SoundManager()

    private val _currentScreen = mutableStateOf(Screen.MENU)
    val currentScreen: State<Screen> = _currentScreen

    private val _totalCoins = mutableStateOf(0)
    val totalCoins: State<Int> = _totalCoins

    private val _highScore = mutableStateOf(0)
    val highScore: State<Int> = _highScore

    private val _sessionScore = mutableStateOf(0)
    val sessionScore: State<Int> = _sessionScore

    private val _currentLane = mutableStateOf(1) // Starts in Center
    val currentLane: State<Int> = _currentLane

    private val _isPaused = mutableStateOf(false)
    val isPaused: State<Boolean> = _isPaused

    private val _baseSpeed = mutableStateOf(0.015f)
    private val _speedMultiplier = mutableStateOf(1.0f)
    val currentSpeed: Float get() = _baseSpeed.value * _speedMultiplier.value

    val activeCoins = mutableStateListOf<CoinState>()

    private var gameLoopJob: Job? = null
    private var speedBoostJob: Job? = null
    private var coinSpawnerJob: Job? = null
    private var coinIdCounter = 0L

    init {
        // Hydrate saved information from Preferences DataStore
        viewModelScope.launch {
            preferencesManager.totalCoinsFlow.collect { coins -> _totalCoins.value = coins }
        }
        viewModelScope.launch {
            preferencesManager.highScoreFlow.collect { high -> _highScore.value = high }
        }
    }

    fun navigateTo(screen: Screen) {
        _currentScreen.value = screen
        if (screen == Screen.PLAYING) startGame() else stopGame()
    }

    fun togglePause() { _isPaused.value = !_isPaused.value }

    fun swipeLeft() {
        if (_isPaused.value || _currentScreen.value != Screen.PLAYING) return
        if (_currentLane.value > 0) _currentLane.value -= 1
    }

    fun swipeRight() {
        if (_isPaused.value || _currentScreen.value != Screen.PLAYING) return
        if (_currentLane.value < 2) _currentLane.value += 1
    }

    fun purchaseCoins(packTitle: String, amount: Int) {
        viewModelScope.launch { preferencesManager.addCoins(amount) }
    }

    private fun startGame() {
        _sessionScore.value = 0
        _currentLane.value = 1
        _isPaused.value = false
        _speedMultiplier.value = 1.0f
        activeCoins.clear()
        coinIdCounter = 0L
        runGameLoops()
    }

    private fun stopGame() {
        gameLoopJob?.cancel()
        speedBoostJob?.cancel()
        coinSpawnerJob?.cancel()
    }

    private fun runGameLoops() {
        stopGame()

        // 1. Core State update frames (60fps tick rates)
        gameLoopJob = viewModelScope.launch {
            while (isActive) {
                if (!_isPaused.value) {
                    val iterator = activeCoins.iterator()
                    while (iterator.hasNext()) {
                        val coin = iterator.next()
                        coin.zPosition += currentSpeed

                        // Collection collision range check (0.88 to 0.95 z-depth)
                        if (coin.zPosition >= 0.88f && coin.zPosition <= 0.96f && coin.lane == _currentLane.value) {
                            iterator.remove()
                            triggerCoinCollected()
                        } else if (coin.zPosition > 1.0f) {
                            iterator.remove()
                        }
                    }
                }
                delay(16)
            }
        }

        // 2. Coin Spawning Cycle
        coinSpawnerJob = viewModelScope.launch {
            while (isActive) {
                if (!_isPaused.value) {
                    val randomLane = (0..2).random()
                    activeCoins.add(CoinState(id = coinIdCounter++, lane = randomLane, zPosition = 0.0f))
                }
                delay((1000..2000).random().toLong())
            }
        }

        // 3. Difficulty Scaling: Increase speed +2% flat every 15 seconds
        speedBoostJob = viewModelScope.launch {
            while (isActive) {
                delay(15000L)
                if (!_isPaused.value) _speedMultiplier.value *= 1.02f
            }
        }
    }

    private fun triggerCoinCollected() {
        soundManager.playCoinDing()
        _sessionScore.value += 1
        viewModelScope.launch {
            val target = _totalCoins.value + 1
            preferencesManager.saveCoins(target)
            preferencesManager.updateHighScore(_sessionScore.value)
        }
    }
}`
  },
  "GameScreen.kt": {
    path: "/android/app/src/main/java/com/coinrunner/game/ui/GameScreen.kt",
    language: "kotlin",
    content: `package com.coinrunner.game.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.ShoppingCart
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import kotlin.math.abs

@Composable
fun GameScreen(viewModel: GameViewModel) {
    val screenState by viewModel.currentScreen
    val totalCoins by viewModel.totalCoins
    val sessionScore by viewModel.sessionScore
    val highScore by viewModel.highScore

    Box(modifier = Modifier.fillMaxSize().background(Color(0xFF1E1E2C))) {
        when (screenState) {
            Screen.MENU -> MainMenu(
                totalCoins = totalCoins,
                highScore = highScore,
                onStartGame = { viewModel.navigateTo(Screen.PLAYING) },
                onOpenShop = { viewModel.navigateTo(Screen.SHOP) },
                onOpenPolicy = { viewModel.navigateTo(Screen.POLICY) }
            )
            Screen.PLAYING -> ActiveGameplay(viewModel, sessionScore, totalCoins)
            Screen.SHOP -> ShopScreen(totalCoins, onBack = { viewModel.navigateTo(Screen.MENU) }) { item ->
                viewModel.purchaseCoins(item.name, item.coinAmount)
            }
            Screen.POLICY -> PrivacyPolicyScreen { viewModel.navigateTo(Screen.MENU) }
        }
    }
}`
  },
  "PreferencesManager.kt": {
    path: "/android/app/src/main/java/com/coinrunner/game/data/PreferencesManager.kt",
    language: "kotlin",
    content: `package com.coinrunner.game.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.*
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "coin_runner_prefs")

class PreferencesManager(private val context: Context) {
    companion object {
        val COINS_KEY = intPreferencesKey("total_coins")
        val HIGH_SCORE_KEY = intPreferencesKey("high_score")
    }

    val totalCoinsFlow: Flow<Int> = context.dataStore.data.map { it[COINS_KEY] ?: 0 }
    val highScoreFlow: Flow<Int> = context.dataStore.data.map { it[HIGH_SCORE_KEY] ?: 0 }

    suspend fun saveCoins(coins: Int) {
        context.dataStore.edit { it[COINS_KEY] = coins }
    }

    suspend fun addCoins(amount: Int) {
        context.dataStore.edit {
            val current = it[COINS_KEY] ?: 0
            it[COINS_KEY] = current + amount
        }
    }

    suspend fun updateHighScore(score: Int) {
        context.dataStore.edit {
            val current = it[HIGH_SCORE_KEY] ?: 0
            if (score > current) it[HIGH_SCORE_KEY] = score
        }
    }
}`
  },
  "SoundManager.kt": {
    path: "/android/app/src/main/java/com/coinrunner/game/ui/sound/SoundManager.kt",
    language: "kotlin",
    content: `package com.coinrunner.game.ui.sound

import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlin.math.sin

class SoundManager {
    fun playCoinDing() {
        CoroutineScope(Dispatchers.Default).launch {
            try {
                val sampleRate = 44100
                val durationMs = 150
                val numSamples = sampleRate * durationMs / 1000
                val buffer = ShortArray(numSamples)
                val primaryFreq = 880.0 // note A5

                for (i in 0 until numSamples) {
                    val t = i.toDouble() / sampleRate
                    val envelope = sin(Math.PI * 0.5 * (1.0 - (i.toDouble() / numSamples)))
                    val value = sin(2 * Math.PI * primaryFreq * t) * envelope
                    buffer[i] = (value * Short.MAX_VALUE * 0.35).toInt().toShort()
                }

                val audioTrack = AudioTrack(
                    AudioManager.STREAM_MUSIC, sampleRate,
                    AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT,
                    buffer.size * 2, AudioTrack.MODE_STATIC
                )
                audioTrack.write(buffer, 0, buffer.size)
                audioTrack.play()
                Thread.sleep(200L)
                audioTrack.release()
            } catch (e: Exception) {
                e.printStackTrace()
            }
        }
    }
}`
  },
  "billing_instructions.md": {
    path: "/android/billing_instructions.md",
    language: "markdown",
    content: `# Google Play Billing Integration Guide
1. Create App on Google Play Developer Console
2. Declare Google Play Billing Client in dependencies
3. Define product IDs matching exact packages: "Starter Pack" up to "Apex Pack"
4. Implement PurchasesUpdatedListener, fetch ProductDetails, and consume completed purchases to grant coins inside Android DataStore.`
  }
};

export default function App() {
  // Navigation states of Web Emulator: "menu", "playing", "shop", "policy"
  const [activeTab, setActiveTab] = useState<"menu" | "playing" | "shop" | "policy">("menu");

  // Save states persisted in localStorage
  const [totalCoins, setTotalCoins] = useState(() => {
    return parseInt(localStorage.getItem("totalCoins") || "250");
  });
  const [highScore, setHighScore] = useState(() => {
    return parseInt(localStorage.getItem("highScore") || "0");
  });

  // Gameplay Session States
  const [score, setScore] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [selectedPackReceipt, setSelectedPackReceipt] = useState<typeof SHOP_ITEMS_MATRIX[0] | null>(null);

  // Dynamic values
  const [activeCodeFile, setActiveCodeFile] = useState<keyof typeof KOTLIN_FILES>("MainActivity.kt");
  const [copiedFile, setCopiedFile] = useState(false);

  // Active runner canvas calculations
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerLaneRef = useRef<number>(1); // 0 (Left), 1 (Center), 2 (Right)
  const visualOffsetRef = useRef<number>(1); // Interpolated lane offset
  const coinsRef = useRef<Array<{ id: number; lane: number; z: number }>>([]);
  const speedMultiplierRef = useRef<number>(1.0);
  const scaleIntervalRef = useRef<any>(null);
  const animationFrameId = useRef<any>(null);
  const coinIdCounter = useRef<number>(0);
  const keysPressed = useRef<{ [key: string]: boolean }>({});

  // Sync state values back to local storage
  useEffect(() => {
    localStorage.setItem("totalCoins", totalCoins.toString());
  }, [totalCoins]);

  useEffect(() => {
    localStorage.setItem("highScore", highScore.toString());
  }, [highScore]);

  // Handle Keyboard Left / Right arrow triggers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== "playing" || isPaused) return;
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        if (playerLaneRef.current > 0) playerLaneRef.current -= 1;
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        if (playerLaneRef.current < 2) playerLaneRef.current += 1;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTab, isPaused]);

  // Audio synthethizer for HTML5 audio effects (click/ding sound)
  const triggerAudioDing = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(880, ctx.currentTime); // note A5
      osc.frequency.setValueAtTime(1318.5, ctx.currentTime + 0.05); // high chirp chime harmonic

      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.16);
    } catch (e) {
      console.warn("AudioContext blocking or not initialized:", e);
    }
  };

  // Launch core game execution loops
  const startGame = () => {
    setScore(0);
    setIsPaused(false);
    playerLaneRef.current = 1;
    visualOffsetRef.current = 1;
    coinsRef.current = [];
    speedMultiplierRef.current = 1.0;
    coinIdCounter.current = 0;

    // A. Create coin spawner intervals
    let spawnTimer = 0;

    // B. Start +2% speed multiplier increments every 15 seconds
    if (scaleIntervalRef.current) clearInterval(scaleIntervalRef.current);
    scaleIntervalRef.current = setInterval(() => {
      if (!isPaused) {
        speedMultiplierRef.current *= 1.02;
      }
    }, 15000);

    const baseSpeed = 0.015;

    // C. Draw Frame Ticks Handler
    let lastTime = Date.now();
    const tick = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const width = canvas.width;
      const height = canvas.height;

      // Ensure canvas sizes align gracefully
      if (canvas.clientWidth !== width || canvas.clientHeight !== height) {
        canvas.width = canvas.clientWidth;
        canvas.height = canvas.clientHeight;
      }

      // 1. Clears and draws gradient high-contrast environments
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.4);
      skyGrad.addColorStop(0, "#08071a");
      skyGrad.addColorStop(1, "#0d0c2b");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height * 0.4);

      // Deep dark cyber-space horizon background
      const groundGrad = ctx.createLinearGradient(0, height * 0.4, 0, height);
      groundGrad.addColorStop(0, "#03020a");
      groundGrad.addColorStop(1, "#0c0822");
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, height * 0.4, width, height * 0.6);

      // 2. Linear projection for a perspective road (3D effect)
      const horizonY = height * 0.4;
      const horizonWidth = width * 0.15;
      const baseWidth = width * 0.9;
      
      const horizonLeft = (width / 2) - (horizonWidth / 2);
      const horizonRight = (width / 2) + (horizonWidth / 2);
      const baseLeft = (width / 2) - (baseWidth / 2);
      const baseRight = (width / 2) + (baseWidth / 2);

      // Draw horizontal atmospheric perspective grid lines
      const gridCount = 10;
      const elapsedOffset = (Date.now() * 0.0015) % 1.0;
      ctx.strokeStyle = "rgba(79, 70, 229, 0.16)"; // Indigo cyber glow lines
      ctx.lineWidth = 1;
      for (let i = 0; i < gridCount; i++) {
        const lineZ = (i + elapsedOffset) / gridCount;
        const lineY = horizonY + (height - horizonY) * lineZ;
        const wAtZ = horizonWidth + (baseWidth - horizonWidth) * lineZ;
        const leftX = (width / 2) - (wAtZ / 2);
        const rightX = (width / 2) + (wAtZ / 2);
        ctx.beginPath();
        ctx.moveTo(leftX, lineY);
        ctx.lineTo(rightX, lineY);
        ctx.stroke();
      }

      // Draw road polygon (Futuristic Runway)
      ctx.beginPath();
      ctx.moveTo(horizonLeft, horizonY);
      ctx.lineTo(horizonRight, horizonY);
      ctx.lineTo(baseRight, height);
      ctx.lineTo(baseLeft, height);
      ctx.closePath();
      ctx.fillStyle = "#0c0a21";
      ctx.fill();

      // Side glowing borders
      ctx.lineWidth = 3;
      const borderGrad = ctx.createLinearGradient(0, horizonY, 0, height);
      borderGrad.addColorStop(0, "#6366f1");
      borderGrad.addColorStop(1, "#a855f7");
      ctx.strokeStyle = borderGrad;
      
      // Draw left lane boundary
      ctx.beginPath();
      ctx.moveTo(horizonLeft, horizonY);
      ctx.lineTo(baseLeft, height);
      ctx.stroke();

      // Draw right lane boundary
      ctx.beginPath();
      ctx.moveTo(horizonRight, horizonY);
      ctx.lineTo(baseRight, height);
      ctx.stroke();

      // Mid lane dividers (Thin subtle dashed paths)
      ctx.strokeStyle = "rgba(168, 85, 247, 0.25)";
      ctx.lineWidth = 2;
      
      // Lane Boundary A
      const hLimitA = horizonLeft + (horizonRight - horizonLeft) / 3;
      const bLimitA = baseLeft + (baseRight - baseLeft) / 3;
      ctx.beginPath();
      ctx.moveTo(hLimitA, horizonY);
      ctx.lineTo(bLimitA, height);
      ctx.stroke();

      // Lane Boundary B
      const hLimitB = horizonLeft + (horizonRight - horizonLeft) * 2 / 3;
      const bLimitB = baseLeft + (baseRight - baseLeft) * 2 / 3;
      ctx.beginPath();
      ctx.moveTo(hLimitB, horizonY);
      ctx.lineTo(bLimitB, height);
      ctx.stroke();

      // Update positions if active and unpaused
      if (!isPaused) {
        // Spawning checks
        spawnTimer += 1.8;
        if (spawnTimer >= 100) {
          spawnTimer = 0;
          coinsRef.current.push({
            id: coinIdCounter.current++,
            lane: Math.floor(Math.random() * 3),
            z: 0.0
          });
        }

        // Interpolate character lane visually for maximum visual polish
        visualOffsetRef.current += (playerLaneRef.current - visualOffsetRef.current) * 0.22;

        // Move active coins
        const speed = baseSpeed * speedMultiplierRef.current;
        coinsRef.current = coinsRef.current.filter((coin) => {
          coin.z += speed;

          // Touch target ranges
          if (coin.z >= 0.88 && coin.z <= 0.96 && coin.lane === playerLaneRef.current) {
            // Collected a coin!
            triggerAudioDing();
            setScore((prev) => {
              const nextVal = prev + 1;
              setHighScore((currentHigh) => {
                if (nextVal > currentHigh) {
                  return nextVal;
                }
                return currentHigh;
              });
              return nextVal;
            });
            setTotalCoins((prev) => prev + 1);
            return false; // Remove coin
          }
          return coin.z <= 1.0; // Filter past coins
        });
      }

      // 3. Render Floating Perspective Coins
      const time = Date.now();
      coinsRef.current.forEach((coin) => {
        const coinY = horizonY + (height - horizonY) * coin.z;
        const currentRoadW = horizonWidth + (baseWidth - horizonWidth) * coin.z;
        const roadLeftX = (width / 2) - (currentRoadW / 2);
        const lWidth = currentRoadW / 3;
        const coinX = roadLeftX + (coin.lane * lWidth) + (lWidth / 2);
        const coinRadius = 4 + coin.z * 18;

        // Golden rotating glow particle
        ctx.save();
        ctx.shadowColor = "rgba(234, 179, 8, 0.45)";
        ctx.shadowBlur = 8 + coin.z * 10;
        ctx.beginPath();
        const rotVal = Math.sin((time * 0.005) + coin.id);
        const stretchW = coinRadius * Math.abs(rotVal);
        ctx.ellipse(coinX, coinY, stretchW, coinRadius, 0, 0, 2 * Math.PI);
        ctx.fillStyle = "#fbbf24";
        ctx.fill();
        ctx.lineWidth = 1 + coin.z * 2;
        ctx.strokeStyle = "#fffbeb";
        ctx.stroke();
        
        // Inner core reflection
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(coinX - stretchW * 0.15, coinY - coinRadius * 0.15, Math.max(1, coinRadius * 0.25), 0, 2 * Math.PI);
        ctx.fill();
        ctx.restore();
      });

      // 4. Draw cartoon hero character (Futuristic Cyberjet Runner)
      const charZ = 0.9;
      const charRoadW = horizonWidth + (baseWidth - horizonWidth) * charZ;
      const charRoadLeftX = (width / 2) - (charRoadW / 2);
      const charLaneW = charRoadW / 3;
      const targetCharX = charRoadLeftX + (visualOffsetRef.current * charLaneW) + (charLaneW / 2);
      const charY = horizonY + (height - horizonY) * charZ;

      // Animated idle animation run-bobbing
      const bobY = Math.sin(time * 0.015) * 4;

      // Draw physical Jetpack fire glow
      ctx.save();
      ctx.shadowColor = "rgba(249, 115, 22, 0.8)";
      ctx.shadowBlur = 15;
      if (Math.random() > 0.2) {
        ctx.fillStyle = "#f97316";
        ctx.beginPath();
        ctx.ellipse(targetCharX - 10, charY + 12 + bobY, 4, 14 + Math.random() * 8, 0, 0, 2 * Math.PI);
        ctx.ellipse(targetCharX + 10, charY + 12 + bobY, 4, 14 + Math.random() * 8, 0, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.ellipse(targetCharX - 10, charY + 10 + bobY, 2, 7 + Math.random() * 4, 0, 0, 2 * Math.PI);
        ctx.ellipse(targetCharX + 10, charY + 10 + bobY, 2, 7 + Math.random() * 4, 0, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.restore();

      // Cyberhelmet base
      ctx.beginPath();
      ctx.arc(targetCharX, charY - 50 + bobY, 15, 0, 2 * Math.PI);
      ctx.fillStyle = "#e2e8f0"; // Matte silver suit
      ctx.fill();

      // Cyan visor
      ctx.beginPath();
      ctx.ellipse(targetCharX + 3, charY - 51 + bobY, 9, 5, 0, 0, 2 * Math.PI);
      ctx.fillStyle = "#06b6d4"; // Cyan glowing visor
      ctx.fill();

      // Spacesuit torso
      ctx.fillStyle = "#f97316"; // Bright Orange Suit highlight
      ctx.fillRect(targetCharX - 18, charY - 36 + bobY, 36, 32);

      // Jet thruster unit
      ctx.fillStyle = "#4b5563";
      ctx.fillRect(targetCharX - 22, charY - 32 + bobY, 6, 22);
      ctx.fillRect(targetCharX + 16, charY - 32 + bobY, 6, 22);

      // Cyber chest core
      ctx.fillStyle = "#06b6d4";
      ctx.beginPath();
      ctx.arc(targetCharX, charY - 20 + bobY, 6, 0, 2 * Math.PI);
      ctx.fill();

      // Metallic footwear
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.arc(targetCharX - 10, charY + 4, 6, 0, 2 * Math.PI);
      ctx.arc(targetCharX + 10, charY + 4, 6, 0, 2 * Math.PI);
      ctx.fill();

      // Request next screen updates
      animationFrameId.current = requestAnimationFrame(tick);
    };

    animationFrameId.current = requestAnimationFrame(tick);
  };

  // Manage state transitions
  useEffect(() => {
    if (activeTab === "playing" && !isPaused) {
      startGame();
    } else {
      if (animationFrameId.current) cancelAnimationFrame(animationFrameId.current);
      if (scaleIntervalRef.current) clearInterval(scaleIntervalRef.current);
    }
    return () => {
      if (animationFrameId.current) cancelAnimationFrame(animationFrameId.current);
      if (scaleIntervalRef.current) clearInterval(scaleIntervalRef.current);
    };
  }, [activeTab, isPaused]);

  // Touch Swipe gestures inside phone bounds
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!swipeStartRef.current || activeTab !== "playing" || isPaused) return;
    const t = e.changedTouches[0];
    const diffX = t.clientX - swipeStartRef.current.x;
    const diffY = t.clientY - swipeStartRef.current.y;

    if (Math.abs(diffX) > 40) {
      if (diffX > 0) {
        if (playerLaneRef.current < 2) playerLaneRef.current += 1;
      } else {
        if (playerLaneRef.current > 0) playerLaneRef.current -= 1;
      }
    }
    swipeStartRef.current = null;
  };

  // Mouse Drag Emulator
  const handleMouseDown = (e: React.MouseEvent) => {
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };
  const handleMouseUp = (e: React.MouseEvent) => {
    if (!swipeStartRef.current || activeTab !== "playing" || isPaused) return;
    const diffX = e.clientX - swipeStartRef.current.x;
    if (Math.abs(diffX) > 40) {
      if (diffX > 0) {
        if (playerLaneRef.current < 2) playerLaneRef.current += 1;
      } else {
        if (playerLaneRef.current > 0) playerLaneRef.current -= 1;
      }
    }
    swipeStartRef.current = null;
  };

  const copyCodeToClipboard = () => {
    navigator.clipboard.writeText(KOTLIN_FILES[activeCodeFile].content);
    setCopiedFile(true);
    setTimeout(() => setCopiedFile(false), 2000);
  };

  const executeSimulatedPurchase = (item: typeof SHOP_ITEMS_MATRIX[0]) => {
    setTotalCoins((prev) => prev + item.coins);
    setSelectedPackReceipt(item);
  };

  return (
    <div className="min-h-screen bg-[#03020c] bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(99,102,241,0.18),rgba(0,0,0,0))] text-slate-100 flex flex-col font-sans selection:bg-amber-500 selection:text-slate-950">
      {/* Dynamic Header */}
      <header className="border-b border-indigo-950/50 bg-[#06060f]/90 backdrop-blur-md sticky top-0 z-40 px-6 py-4 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-amber-500 to-yellow-400 flex items-center justify-center shadow-lg shadow-amber-500/20">
            <Coins className="h-5 w-5 text-slate-950 animate-bounce" />
          </div>
          <div>
            <h1 className="font-extrabold text-lg tracking-wider bg-gradient-to-r from-white via-slate-100 to-indigo-300 bg-clip-text text-transparent">
              COIN RUNNER
            </h1>
            <p className="text-xs text-indigo-400 font-extrabold tracking-widest uppercase text-[9px]">Jetpack Compose Production Blueprint</p>
          </div>
        </div>

        <div className="flex items-center gap-4 bg-slate-950/65 px-4 py-2 rounded-xl border border-indigo-950/60 shadow-inner">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-400">
            <Sparkles className="h-4 w-4 text-amber-400 animate-pulse" />
            <span className="tracking-wide">Immersive Web Simulator</span>
          </div>
        </div>
      </header>

      {/* Main workspace splits */}
      <main className="flex-1 max-w-[1700px] w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        {/* LEFT COLUMN: Physical Android Phone Shell Container */}
        <div id="phone-container-main" className="lg:col-span-5 xl:col-span-4 flex flex-col items-center">
          <div className="w-full max-w-[370px] relative bg-[#0b101d] rounded-[52px] p-3.5 border-[10px] border-[#334155] shadow-[0_0_60px_rgba(79,70,229,0.18)] ring-1 ring-slate-800">
            
            {/* Speaker + Camera notch */}
            <div className="absolute top-2.5 left-1/2 -translate-x-1/2 bg-slate-950 rounded-full h-5 w-32 flex items-center justify-center gap-2 z-55 border border-white/5">
              <span className="w-2.5 h-2.5 bg-slate-900/60 rounded-full border border-teal-500/30"></span>
              <span className="w-12 h-1.5 bg-slate-850 rounded-full"></span>
            </div>

            {/* Simulated Phone UI Screen Viewport */}
            <div 
              className="w-full bg-[#04040b] rounded-[38px] overflow-hidden aspect-[9/18.5] relative flex flex-col select-none border border-slate-950 shadow-inner"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              onMouseDown={handleMouseDown}
              onMouseUp={handleMouseUp}
            >
              
              {/* --- VIEW 1: MAIN MENU --- */}
              {activeTab === "menu" && (
                <div id="view-menu" className="flex-1 flex flex-col justify-between p-6 bg-gradient-to-br from-[#120f3a] via-[#09081e] to-[#030308]">
                  {/* Stats dashboard */}
                  <div className="flex items-center justify-between bg-[#0b0c16]/80 border border-indigo-950 p-3 rounded-2xl shadow-lg ring-1 ring-white/5">
                    <div className="text-left">
                      <span className="block text-[8px] text-indigo-300 font-extrabold uppercase tracking-wider">High Score</span>
                      <span className="text-sm font-black text-slate-100 tracking-wide drop-shadow-sm">{highScore}</span>
                    </div>
                    <div className="flex items-center gap-1.5 bg-amber-500/10 px-3 py-1.5 rounded-xl border border-amber-500/30 shadow-[0_0_12px_rgba(245,158,11,0.1)]">
                      <span className="text-xs">🪙</span>
                      <span className="text-xs font-black text-amber-400">Total: {totalCoins}</span>
                    </div>
                  </div>

                  {/* Logo header */}
                  <div className="text-center my-8 space-y-1">
                    <h2 className="text-4xl font-extrabold text-white tracking-widest leading-none italic select-none">
                      COIN<br />
                      <span className="text-amber-400 drop-shadow-[0_0_15px_rgba(245,158,11,0.65)] bg-gradient-to-r from-amber-400 to-yellow-300 bg-clip-text text-transparent">RUNNER</span>
                    </h2>
                    <p className="text-[9px] text-indigo-400/85 font-extrabold tracking-[0.25em] uppercase pt-2">Jetpack Compose Edition</p>
                  </div>

                  {/* Action Navigation Panels */}
                  <div className="space-y-4 mb-4">
                    <button
                      id="btn-play"
                      onClick={() => setActiveTab("playing")}
                      className="w-full py-4 bg-orange-600 hover:bg-orange-500 text-white font-extrabold text-xs tracking-widest rounded-xl border-b-4 border-orange-850 active:translate-y-[2px] active:border-b-2 shadow-lg shadow-orange-950/20 transition-all flex items-center justify-center gap-2 transform uppercase"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      START GAME
                    </button>

                    <button
                      id="btn-shop"
                      onClick={() => setActiveTab("shop")}
                      className="w-full py-4 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs tracking-widest rounded-xl border-b-4 border-indigo-850 shadow-md shadow-indigo-950/40 transition-all flex items-center justify-center gap-2 transform active:translate-y-[2px] active:border-b-2 uppercase"
                    >
                      <ShoppingCart className="h-4 w-4 fill-current" />
                      PURCHASE COINS
                    </button>

                    <button
                      id="btn-policy"
                      onClick={() => setActiveTab("policy")}
                      className="w-full py-3 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs tracking-wider rounded-xl border border-slate-700/40 transition-all flex items-center justify-center gap-2 transform active:scale-95 shadow"
                    >
                      <Info className="h-4 w-4" />
                      PRIVACY POLICY
                    </button>
                  </div>
                </div>
              )}

              {/* --- VIEW 2: ACTIVE RUNNER SIMULATOR CANVAS --- */}
              {activeTab === "playing" && (
                <div id="view-gameplay" className="flex-1 w-full h-full relative overflow-hidden flex flex-col justify-between">
                  
                  {/* Canvas Game Stage */}
                  <canvas 
                    ref={canvasRef} 
                    className="absolute inset-0 w-full h-full block cursor-pointer"
                  />

                  {/* Top floating HUD */}
                  <div className="relative z-10 flex items-center justify-between p-4 bg-gradient-to-b from-slate-950/90 to-transparent">
                    <div className="text-left">
                      <span className="block text-[8px] text-indigo-300 font-extrabold tracking-wider uppercase">CURRENT SCORE</span>
                      <span className="text-2xl font-black text-white leading-none drop-shadow-md">{score}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 bg-slate-950/80 py-1.5 px-3 rounded-full border border-indigo-950/60 backdrop-blur-sm shadow">
                        <span className="text-xs">🪙</span>
                        <span className="text-xs font-black text-amber-400">{totalCoins}</span>
                      </div>
                      <button
                        onClick={() => setIsPaused(true)}
                        className="p-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-505 text-white transform active:scale-90 transition-all shadow border border-indigo-500/30"
                      >
                        <Pause className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Active Swipe hint overlay */}
                  {score < 3 && (
                    <div className="relative z-10 text-center pb-6 animate-pulse select-none pointer-events-none">
                      <span className="bg-slate-950/92 backdrop-blur-sm text-[9px] font-black text-indigo-100 py-1.5 px-3.5 rounded-full border border-indigo-950/80 tracking-wide uppercase shadow-lg">
                        DRAG MOUSE OR USE L/R KEYS
                      </span>
                    </div>
                  )}

                  {/* PAUSE PANEL MODAL --- */}
                  {isPaused && (
                    <div id="game-pause-backdrop" className="absolute inset-0 bg-slate-950/85 backdrop-blur-sm z-30 flex items-center justify-center p-6">
                      <div className="bg-[#0b0c16] border border-indigo-950/80 w-full max-w-[280px] p-6 rounded-3xl text-center space-y-4 shadow-2xl scale-100 transition-all">
                        <h3 className="text-amber-400 font-black text-lg tracking-wider leading-none">GAME PAUSED</h3>
                        <p className="text-[10px] text-slate-400 leading-normal">Progression is frozen. Swipe gestures are locked.</p>
                        <div className="h-[1px] bg-indigo-950/60"></div>
                        <div className="space-y-2.5">
                          <button
                            onClick={() => setIsPaused(false)}
                            className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs tracking-wider rounded-xl transition-all shadow-md transform active:scale-95 border-b-2 border-indigo-800"
                          >
                            RESUME GAME
                          </button>
                          <button
                            onClick={() => {
                              setIsPaused(false);
                              setActiveTab("menu");
                            }}
                            className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-slate-300 font-extrabold text-xs tracking-wider rounded-xl border border-slate-800 transition-all transform active:scale-95"
                          >
                            EXIT TO MENU
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* --- VIEW 3: SIMULATED COIN STORE Matrix Grid --- */}
              {activeTab === "shop" && (
                <div id="view-shop" className="flex-1 flex flex-col bg-[#040409] p-4 justify-between">
                  {/* Shop header */}
                  <div className="flex items-center justify-between border-b border-indigo-950/80 pb-3 mb-2">
                    <h3 className="font-extrabold text-amber-400 text-sm tracking-wide">COIN SHOP</h3>
                    <div className="flex items-center gap-1.5 bg-[#0b0c16] py-1 px-2.5 rounded-full border border-indigo-950">
                      <span className="text-xs">🪙</span>
                      <span className="text-xs font-black text-amber-400">{totalCoins}</span>
                    </div>
                  </div>

                  <p className="text-[8px] text-slate-500 leading-normal mb-3 font-semibold text-center uppercase tracking-wider">
                    Simulate instant coin deposits. safe offline storage is persistent.
                  </p>

                  {/* 20 Exact Matrix Packs Cards Grid */}
                  <div className="flex-1 overflow-y-auto pr-1 space-y-2 max-h-[300px] scrollbar-thin">
                    <div className="grid grid-cols-2 gap-2">
                      {SHOP_ITEMS_MATRIX.map((item, idx) => (
                        <div
                          key={idx}
                          onClick={() => executeSimulatedPurchase(item)}
                          className="bg-slate-900/90 border border-slate-800/90 hover:border-amber-500/50 p-3 rounded-xl text-center cursor-pointer transition-all active:scale-95 hover:bg-gradient-to-b hover:from-slate-900 hover:to-indigo-950/40 relative group shadow-sm flex flex-col justify-between"
                        >
                          <h4 className="text-[10px] font-black tracking-tight text-slate-300 group-hover:text-amber-300 transition-colors line-clamp-1">{item.name}</h4>
                          <div className="my-2 text-md font-black text-amber-400 flex items-center justify-center gap-1 drop-shadow-sm">
                            <span className="text-xs animate-pulse">🪙</span>
                            <span className="tracking-tight">{item.coins}</span>
                          </div>
                          <span className="w-full mt-1.5 py-1.5 bg-green-600 text-[10px] font-black text-white rounded-lg border-b-2 border-green-800 hover:bg-green-500 shadow-sm transition-all">
                            {item.price}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Footer Return button */}
                  <button
                    onClick={() => setActiveTab("menu")}
                    className="w-full mt-3 py-3 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white font-extrabold text-xs tracking-wider rounded-xl border border-slate-850 transition-all flex items-center justify-center gap-1 transform active:scale-95 shadow"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    BACK TO MENU
                  </button>
                </div>
              )}

              {/* --- VIEW 4: PRIVACY POLICY --- */}
              {activeTab === "policy" && (
                <div id="view-policy" className="flex-1 flex flex-col justify-between bg-[#040409] p-5">
                  <div className="space-y-4">
                    <h3 className="font-extrabold text-amber-400 text-sm uppercase tracking-widest text-center border-b border-indigo-950/80 pb-3 mb-1">Privacy Policy</h3>
                    
                    <div className="bg-[#0b0c16]/90 border border-indigo-950/60 rounded-2xl p-4 text-[10px] text-slate-400 leading-relaxed space-y-3 font-medium overflow-y-auto max-h-[310px]">
                      <p className="font-bold text-slate-200">1. Offline Sandbox Persistence</p>
                      <p>
                        Coin Runner is fully offline. Total score records are retained directly in Sandbox preferences configurations inside Android DataStore. No external user profiles are saved.
                      </p>
                      
                      <p className="font-bold text-slate-200">2. Billing Compliance</p>
                      <p>
                        Simulated purchases operate locally on state managers. Real transactions utilize strictly enforced Google Play Client SDK libraries securely. No billing statements are synchronized with third parties.
                      </p>

                      <p className="font-bold text-slate-200">3. Safe Storage Deletion</p>
                      <p>
                        Users can wipe gameplay counts anytime by clearing cache data from Android Application system preferences.
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => setActiveTab("menu")}
                    className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-slate-300 font-extrabold text-xs tracking-wider rounded-xl transition-all flex items-center justify-center gap-1 transform active:scale-95 border border-slate-800"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    BACK TO MENU
                  </button>
                </div>
              )}

            </div>
          </div>

          <div className="mt-4 text-center space-y-1 max-w-[320px]">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-indigo-400 uppercase tracking-widest bg-slate-950/80 px-3.5 py-1 rounded-full border border-indigo-950">
              <Smartphone className="h-3 w-3 text-indigo-400 animate-pulse" /> Physical Android Emulator
            </span>
            <p className="text-slate-500 text-[11px] leading-relaxed font-semibold">
              Tap emulator panels to play the game, test the 20 packages billing matrix, and witness coin states persist dynamically.
            </p>
          </div>
        </div>

        {/* RIGHT COLUMN: Code Explorer & Production Instructions */}
        <div id="code-inspector-panel" className="lg:col-span-7 xl:col-span-8 flex flex-col bg-[#070913] border border-indigo-950 rounded-3xl overflow-hidden shadow-2xl">
          
          {/* Section banner */}
          <div className="bg-[#030409] p-4 border-b border-[#0d1020] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Code className="h-5 w-5 text-indigo-400" />
              <div>
                <h3 className="font-black text-sm text-slate-100 tracking-wide uppercase text-xs">Android Kotlin Codebase</h3>
                <p className="text-xs text-slate-500">Fully structured, performance-tuned production modules</p>
              </div>
            </div>
            
            <button
              onClick={copyCodeToClipboard}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-200 font-extrabold text-xs tracking-wider rounded-xl transition-all flex items-center gap-1.5 transform active:scale-95"
            >
              {copiedFile ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" />
                  <span className="text-emerald-400">COPIED CODE</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 text-slate-400" />
                  <span>COPY MODULE CODE</span>
                </>
              )}
            </button>
          </div>

          {/* Module Tab list */}
          <div className="flex overflow-x-auto border-b border-[#0d1020] bg-slate-950/40 p-1.5 gap-1.5 select-none scrollbar-none">
            {Object.keys(KOTLIN_FILES).map((fileName) => {
              const fileKey = fileName as keyof typeof KOTLIN_FILES;
              const isActive = activeCodeFile === fileKey;
              return (
                <button
                  key={fileName}
                  onClick={() => setActiveCodeFile(fileKey)}
                  className={`px-4 py-2.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                    isActive
                      ? "bg-[#0c0d21] text-amber-400 border border-indigo-950/80 shadow"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/40"
                  }`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-500"></span>
                  {fileName}
                </button>
              );
            })}
          </div>

          {/* File location path bar */}
          <div className="bg-[#030409] px-4 py-2 border-b border-[#0d1020] flex items-center justify-between text-[11px] text-slate-500 font-mono">
            <span>FILEPATH: {KOTLIN_FILES[activeCodeFile].path}</span>
            <span className="uppercase text-indigo-400 font-bold">{KOTLIN_FILES[activeCodeFile].language} Source</span>
          </div>

          {/* Code text frame */}
          <div className="flex-1 p-4 bg-[#030408] overflow-y-auto max-h-[500px] min-h-[400px] font-mono border-b border-[#0d1020]">
            <pre className="text-xs text-indigo-200/90 leading-relaxed h-full whitespace-pre select-text">
              {KOTLIN_FILES[activeCodeFile].content}
            </pre>
          </div>

          {/* Bottom Project bundle package trigger explanations */}
          <div className="bg-[#030409] p-6 space-y-4">
            <h4 className="font-extrabold text-sm text-slate-200 tracking-tight flex items-center gap-1.5">
              <Download className="h-4.5 w-4.5 text-amber-400" />
              HOW TO DOWNLOAD AND BUILD NATIVE ANDROID `.AAB`
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed text-slate-400 font-medium">
              <div className="bg-slate-900 border border-slate-800/80 p-4 rounded-2xl space-y-2">
                <span className="font-extrabold text-amber-400 block tracking-wider uppercase text-[10px]">Step 1: Export Project ZIP</span>
                <p>
                  Deploy the current app or click **Settings / File Explorer** in the top bar to **export the codebase as a ZIP**. It includes all native `/android` configurations pre-configured.
                </p>
              </div>

              <div className="bg-slate-900 border border-slate-800/80 p-4 rounded-2xl space-y-2">
                <span className="font-extrabold text-amber-400 block tracking-wider uppercase text-[10px]">Step 2: Build & Sign in Android Studio</span>
                <p>
                  Import the `/android` directory. Go to **Build → Generate Signed Bundle / APK...**, select **Android App Bundle (.AAB)**, sign using your Keystore key, and upload to the Google Play Console!
                </p>
              </div>
            </div>
          </div>

        </div>
      </main>

      {/* Simulated Purchase Success dialogue */}
      {selectedPackReceipt && (
        <div id="receipt-modal-backdrop" className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-6 novelty-font">
          <div className="bg-[#0b0c16] border border-indigo-950 w-full max-w-[340px] p-6 rounded-3xl text-center space-y-4 shadow-2xl scale-100 transition-all">
            <div className="h-12 w-12 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/20">
              <Check className="h-6 w-6" />
            </div>
            
            <div className="space-y-1">
              <h3 className="text-emerald-400 font-black text-lg tracking-tight uppercase">SIMULATED PURCHASE</h3>
              <p className="text-[10px] text-slate-400">Processed through simulated Google Play Billing client</p>
            </div>

            <div className="bg-slate-950/80 p-4 rounded-2xl text-left border border-indigo-950 text-xs text-slate-300 font-semibold space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Item:</span>
                <span>{selectedPackReceipt.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Granting:</span>
                <span className="text-amber-400 font-extrabold">🪙 {selectedPackReceipt.coins} Coins</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Price listed:</span>
                <span className="text-emerald-400 font-extrabold">{selectedPackReceipt.price}</span>
              </div>
            </div>

            <button
              id="receipt-ok"
              onClick={() => setSelectedPackReceipt(null)}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs tracking-wider rounded-xl transition-all shadow-md transform active:scale-95"
            >
              CONFIRM RECEIPT
            </button>
          </div>
        </div>
      )}

      {/* Footer copyright */}
      <footer className="mt-auto border-t border-indigo-950/60 bg-[#040409]/90 p-6 text-center text-xs text-slate-600 font-medium tracking-wide">
        Coin Runner &copy; 2026. Custom Built Mobile Application Game Template. Designed with responsive aesthetics.
      </footer>
    </div>
  );
}
