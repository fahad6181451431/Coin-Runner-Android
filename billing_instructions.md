# Coin Runner: Google Play Billing & Production Signing Guide

This guide details how to link the Google Play Developer Console billing API, hook up real purchases, and build/sign a production `.AAB` (Android App Bundle) for upload.

---

## Part 1: Integrating Google Play Billing SDK

The app architecture is pre-configured with Google Play Billing Client dependencies in `build.gradle.kts`. Follow these steps to implement in code:

### Step A: Initialize BillingClient
In your production code, initialize the `BillingClient` in your `MainActivity` or a dedicated repository:

```kotlin
import com.android.billingclient.api.*

class BillingManager(
    private val context: Context,
    private val onCoinsCredited: (Int) -> Unit
) : PurchasesUpdatedListener {

    private val billingClient = BillingClient.newBuilder(context)
        .setListener(this)
        .enablePendingPurchases()
        .build()

    fun startConnection() {
        billingClient.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(billingResult: BillingResult) {
                if (billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
                    // Query available products
                    queryProductDetails()
                }
            }
            override fun onBillingServiceDisconnected() {
                // Retry connector logic here
            }
        })
    }
}
```

### Step B: Query & Buy Products
Prepare your list of `QueryProductDetailsParams` corresponding to the console In-App Product IDs. For example:
- `starter_pack` (100 coins)
- `small_pack` (200 coins)
- ... (and the rest of our 20 exact matrix list item IDs)

Define them as consumable In-App Products:

```kotlin
private val productList = listOf(
    QueryProductDetailsParams.Product.newBuilder()
        .setProductId("starter_pack")
        .setProductType(BillingClient.ProductType.INAPP)
        .build()
    // ... Add others matching Console IDs
)
```

Launch the billing purchase flow when a user taps a shop card:

```kotlin
fun launchPurchase(activity: Activity, productDetails: ProductDetails) {
    val flowParams = BillingFlowParams.newBuilder()
        .setProductDetailsParamsList(
            listOf(
                BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(productDetails)
                    .build()
            )
        )
        .build()
    billingClient.launchBillingFlow(activity, flowParams)
}
```

### Step C: Handle & Consume Completed Purchases
Ensure you immediately **consume** the purchased package so a user can buy it multiple times. Credit the coin totals dynamically in the DataStore state:

```kotlin
override fun onPurchasesUpdated(billingResult: BillingResult, purchases: List<Purchase>?) {
    if (billingResult.responseCode == BillingClient.BillingResponseCode.OK && purchases != null) {
        for (purchase in purchases) {
            if (purchase.purchaseState == Purchase.PurchaseState.PURCHASED) {
                handleConsumablePurchase(purchase)
            }
        }
    }
}

private fun handleConsumablePurchase(purchase: Purchase) {
    val consumeParams = ConsumeParams.newBuilder()
        .setPurchaseToken(purchase.purchaseToken)
        .build()

    billingClient.consumeAsync(consumeParams) { billingResult, _ ->
        if (billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
            // Locate product mapping and trigger state increases
            val amount = getCoinAmountForProduct(purchase.products.firstOrNull())
            onCoinsCredited(amount)
        }
    }
}
```

---

## Part 2: Play Developer Console Setup

1. **Create App in Play Console**:
   - Go to [Google Play Console](https://play.google.com/console).
   - Click "Create App". Fill in details matching `com.coinrunner.game`, selecting **Game** and **Portrait Portrait layout**.
2. **Setup In-App Purchases (Products Matrix)**:
   - Expand the **Monetize** tab in the sidebar navigation → **In-app products**.
   - Click **Create product**.
   - Input your unique Product ID (e.g. `starter_pack`), Title (e.g., "Starter Pack"), Description, and Price (e.g., `$1.01` USD). Create all 20 packages matching the absolute prices specified in the game engine:
     * `starter_pack` | 100 coins | $1.01
     * `small_pack` | 200 coins | $2.01
     * `medium_pack` | 300 coins | $3.01
     * `large_pack` | 400 coins | $4.01
     * ... Up to `apex_pack` | 20000 coins | $500.00
   - Set all packages to **Active**.

---

## Part 3: Packaging and Generating a Signed Production `.AAB`

An **Android App Bundle (.AAB)** is the standard upload mechanism to publish apps on Google Play.

### Method A: Building via Android Studio (GUI)
1. Open the project folder in **Android Studio**.
2. Select **Build** (top window ribbon) → **Generate Signed Bundle / APK...**
3. Mark **Android App Bundle** and click **Next**.
4. Create or load a secure **Key Store File** (JKS format):
   - Choose a safe repository filepath.
   - Set secure passwords for both key store password and alias key.
   - Click **Create**.
5. Set the variant flag to **release**.
6. Select **Finish**. Android Studio compiles and packages the optimized build into `/app/release/app-release.aab`.

### Method B: Building via Gradle (Command Line)
To execute continuous integrations (CI/CD) or command lines, configure your `signingConfigs` directly inside your `app/build.gradle.kts`:

```kotlin
signingConfigs {
    create("release") {
        storeFile = file(System.getenv("KEYSTORE_FILE_PATH") ?: "keystore.jks")
        storePassword = System.getenv("KEYSTORE_PASSWORD")
        keyAlias = System.getenv("KEY_ALIAS")
        keyPassword = System.getenv("KEY_PASSWORD")
    }
}
```

Run this terminal command in your root directory:
```bash
./gradlew bundleRelease
```
The compiled, signed, and ready-to-publish App Bundle will be output successfully to:
`[PROJECT_ROOT]/app/build/outputs/bundle/release/app-release.aab`
