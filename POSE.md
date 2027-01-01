# Wearly 真人姿勢生成（實驗版）

先依 README.md 安裝本機 AI、去背、GPU 換裝與自動選區。關閉服務，執行 setup_pose.bat，確認模型來源與條件後選 Y。另預留約 10 GB。看到 Pose CUDA test passed 後執行 start.bat。

安裝器建立 .venv-pose，從既有 .venv-ai 讀取 PyTorch。只在安裝時下載模型，安裝測試會使用灰色參考圖跑兩步。若下載中斷可重新執行。推論程式使用本機權重，與 CatVTON 共用 GPU 工作鎖。photo_pose_status.json 僅記錄階段、時間、模型資訊或錯誤類別。

## 操作

1. 從虛擬試穿進入 3D 試衣間，展開姿勢與關節。選擇展臂或跨步。跨步建議旋轉約 30 度，避免雙腿重疊。
2. 選「用此骨架生成真人照片」。投影使用正面左右 55 度內的視角。控制圖採用 18 個二維關節，無法完整表達手指、深度和遮擋。拖動彩色節點微調。
3. 選取本人或獲授權的成人全身著裝照。若要參考上一次的穿搭，可選已下載的試穿成品。原始照片保持不變。
4. 選平衡、姿勢優先或外觀優先。固定種子方便比較，換種子可嘗試其他結果。按本機生成，等候 28 步並保持頁面開啟。
5. 下載成品 PNG，或按「接著用 CatVTON 換裝」。先下載要保留的生成圖。彎臂、交疊處請核對遮罩，必要時手動修正。

這是生成式預覽，會重繪臉、服裝和背景。無法保證身分、圖案或尺寸一致。若出現空白或錯誤，請查看 photo_pose_status.json 並重跑安裝測試。使用原有 CatVTON 時仍應遵守其非商業用途限制。

## 模型來源

- https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5
- https://huggingface.co/lllyasviel/control_v11p_sd15_openpose
- https://huggingface.co/h94/IP-Adapter
