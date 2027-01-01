# 日著 Wearly · AI 衣櫃 MVP

Windows 本機單人版。從衣櫃挑出上衣、下身和鞋子，依場合、氣溫和穿著紀錄推薦組合。可選裝 FashionCLIP、CatVTON、真人姿勢生成及 Gemini。

**第一次使用只需 Git 和 Windows x64 Python 3.12。** 基本版只用 Python 標準函式庫，內附 9 件示範衣物。不需 GPU、模型、商品庫或 API key。所有命令從專案根目錄執行，不需要啟用 PowerShell 虛擬環境指令碼。

## 1. 取得與啟動

安裝 Git for Windows 與 Python 3.12 x64，安裝 Python 時勾選啟動器及 PATH。到 GitHub 的 Code → HTTPS 複製此倉庫網址，在 PowerShell 執行以下命令，貼入網址並按 Enter。

```powershell
$repo = Read-Host "GitHub HTTPS clone URL"
git clone $repo Wearly
Set-Location Wearly
.\start.bat
```

也可解壓完整原始碼後直接雙擊 start.bat。第一次建立 .venv 和空白 .env，啟動服務時建立本機穿搭筆記。若已安裝 .venv-ai，啟動器會優先選用它。保持終端機開啟，瀏覽 [本機日著](http://127.0.0.1:8765/)。按 Ctrl+C 停止服務。

**首次驗收**　在「今日穿搭」保留示範單品，輸入「上課、日系」，手動填 24°C，按「搭配看看」。鎖定上衣後替換下身，確認上衣維持不變。收藏一套，在「穿搭日誌」查看。重新啟動後收藏應仍在。無需向其他組員索取資料庫。

## 2. 依分工選裝

只做介面或基本推薦可略過本節。先停止服務，逐一執行下列批次檔，確認每一步成功再繼續。首次下載需要網路與足夠磁碟空間，安裝前請確認模型與資料集條款。不要把其他電腦的虛擬環境複製到專案內。

|順序|PowerShell 指令|用途與完成條件|
|---|---|---|
|1| `.\install_ai.bat` |建立 .venv-ai，安裝 PyTorch CUDA 12.6 版本、OpenCLIP 及 [FashionCLIP](https://huggingface.co/Marqo/marqo-fashionCLIP)。通過示範搜尋。沒有 CUDA 時外觀搜尋可用 CPU。|
|2| `.\install_cut.bat` |安裝 ONNX Runtime、U²-Net 輕量去背模型。看到 Local cutout ready。|
|3| `.\install_gpu.bat` |需要可供 PyTorch 使用的 NVIDIA CUDA GPU。建立 .venv-vton，下載 CatVTON 相關權重並做兩步測試。詳見 [換裝說明](GPU-README.md)。|
|4| `.\setup_mask.bat` |驗證換裝環境，安裝 [SegFormer 衣物分割](https://huggingface.co/Xenova/segformer_b2_clothes)，提供自動選區與姿勢修正。|
|5| `.\setup_pose.bat` |建立 .venv-pose，下載 SD 1.5、ControlNet、IP-Adapter Plus，另預留約 10 GB。詳見 [姿勢說明](POSE.md)。|

完成所需步驟後重新執行 `.\start.bat`，按 Ctrl+F5。兩個 GPU 環境會讀取 .venv-ai 的 PyTorch，請保留該環境。同時只跑一個 GPU 工作。核心套件版本寫在各安裝腳本，採展示機的 Python 3.12 配置。更換 Python 版本或 CUDA 安裝來源前先在獨立副本測試。

**選用商品庫**　完成步驟 1 後執行 `.\import_hm.bat`。腳本用 PyArrow 讀取 [H&M 圖片及說明資料](https://huggingface.co/datasets/tomytjandra/h-and-m-fashion-caption)，快取可能達約 6.3 GB，目標為三類各 30 件。中斷後可執行 `.\resume_hm.bat`。鞋子不足時可另確認 [補鞋資料來源](https://huggingface.co/datasets/ashraq/fashion-product-images-small) 再執行 `.\fill_shoes.bat`。可用 `.\.venv-ai\Scripts\python.exe check_catalog.py` 檢查。實際筆數取決於資料來源和下載結果。

**選用 Gemini**　首次啟動後，以文字編輯器在本機 .env 填入自己的 GEMINI_API_KEY，CLOSET_MODEL 可留空。系統環境變數優先。重啟後執行模型連線檢查。雲端評選、看圖評分等功能可能收費並傳送需求、偏好或照片。請先取得授權。只使用本機模式時留空金鑰並避免雲端操作。查天氣會向 Open-Meteo 傳送城市座標，可改用手動氣溫。

## 3. 核心操作

- 我的衣櫃 → 新增衣物，檢查分類和標籤。送洗中的衣物不參與搭配。自有三類單品齊備後可關閉示範品。
- 今日穿搭 → 產生最多 3 或 6 套，鎖定、替換、收藏或不喜歡。正負回饋都具備後才啟用個人化邏輯迴歸。一週穿搭可鎖定日期再重排。
- 虛擬試穿 → 2D 疊圖、3D 人台、姿勢與關節。人台僅供預覽，不能推算精準尺寸。
- 本機 GPU 寫實換裝 → 選本人或獲授權的成人著裝照，檢查遮罩後換裝。整套依下身、上衣順序生成，鞋沿用照片，批次最多三套。
- 3D 人台 → 用此骨架生成真人照片 → 28 步生成 → 比較正面五官、衣物花紋、背景。下載目前預覽後再關閉。側臉、手指、文字與被遮擋背景可能失真。

## 4. 組員分工與測試

|分工|主要檔案|
|---|---|
|前端與整合|index.html、gallery.js、week.js、insights.js|
|API 與資料|app.py、album.py、catalog.py、hm_photos.py|
|推薦與檢索|vision.py、personal.py、retrieval.py、style_lab.py、style_library.json|
|影像與試穿|portrait.py / .js、mesh.js、tailor.js、studio.py、clothing_mask.py、gpu_fit.py、photo_pose.py / .js|

瀏覽器透過同源 POST /api 傳 JSON，以 op 區分動作。建議由一位組員整合 index.html，另一位整合 app.py。提交前在基本版環境執行以下命令。若從未建立基本環境，先執行 `py -3.12 setup_env.py`。

```powershell
.\.venv\Scripts\python.exe -X utf8 -m unittest discover
.\.venv\Scripts\python.exe -X utf8 smoke_test.py
git status --short
git diff --cached --stat
```

smoke_test.py 用暫存資料庫直接測試 HTTP 處理器，不佔用連接埠。GitHub Actions 設定在 Windows 跑相同測試，不需要金鑰或實體 GPU。模型品質須另外用授權素材驗收。

## 5. 資料保護與疑難排解

- .env、knowledge.json、closet.db、catalog.db、狀態紀錄、虛擬環境及權重留在本機。knowledge.example.json 是內建建議，勿將個人筆記貼回範本。資料庫沒有加密，請勿公開本機服務。瀏覽器也可能存有輪廓資料。
- 建立分支後只加入要提交的程式檔，推送前檢查差異。不要強制加入忽略檔。若曾把密鑰推到其他倉庫，請撤銷並更換密鑰。
- 無法啟動時檢查 `py -3.12 --version`，確認沒有舊服務佔用 8765。若 AI 安裝中斷，可先用 `.\.venv\Scripts\python.exe app.py` 執行基本版。
- 模型未載入時先檢查網路、磁碟、GPU 驅動及安裝腳本最早的錯誤。用 verify_gpu.bat 驗證換裝。姿勢的 setup_ok 只代表安裝測試，實際生成須看到 photo_pose_status.json 的 done 和 28 步。沒有 GPU 可先跳過步驟 3–5。
- 倉庫只包含程式與示範素材。CatVTON 依專案說明限非商業用途。請逐一核對第三方模型和商品素材授權，團隊發布前另議程式碼授權方式。
