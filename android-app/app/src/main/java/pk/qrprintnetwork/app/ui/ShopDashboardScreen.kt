package pk.qrprintnetwork.app.ui

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.firebase.auth.FirebaseAuth
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import pk.qrprintnetwork.app.BuildConfig
import pk.qrprintnetwork.app.data.FirestoreRepository
import pk.qrprintnetwork.app.data.OrderSummary
import pk.qrprintnetwork.app.data.ShopSummary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PakistanQrPrintApp() {
    val auth = remember { FirebaseAuth.getInstance() }
    val repo = remember { FirestoreRepository() }
    var currentUser by remember { mutableStateOf(auth.currentUser) }
    var selectedTab by remember { mutableIntStateOf(0) }
    var shop by remember { mutableStateOf<ShopSummary?>(null) }
    var orders by remember { mutableStateOf<List<OrderSummary>>(emptyList()) }

    DisposableEffect(currentUser) {
        val uid = currentUser?.uid
        if (uid == null) {
            onDispose { }
        } else {
            val sReg = repo.observeMyShop(uid) { shop = it }
            val oReg = repo.observeShopOrders(uid) { orders = it }
            onDispose {
                sReg.remove()
                oReg.remove()
            }
        }
    }

    if (currentUser == null) {
        LoginScreen(
            onSignedIn = { currentUser = auth.currentUser }
        )
        return
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(shop?.shopName ?: "Pakistan QR Print", fontWeight = FontWeight.Bold) },
                actions = {
                    TextButton(onClick = {
                        auth.signOut()
                        currentUser = null
                    }) { Text("Sign Out") }
                }
            )
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(selected = selectedTab == 0, onClick = { selectedTab = 0 }, icon = {}, label = { Text("Dashboard") })
                NavigationBarItem(selected = selectedTab == 1, onClick = { selectedTab = 1 }, icon = {}, label = { Text("Orders") })
                NavigationBarItem(selected = selectedTab == 2, onClick = { selectedTab = 2 }, icon = {}, label = { Text("Shop QR") })
                NavigationBarItem(selected = selectedTab == 3, onClick = { selectedTab = 3 }, icon = {}, label = { Text("Profile") })
            }
        }
    ) { padding ->
        Box(modifier = Modifier.padding(padding).fillMaxSize().padding(16.dp)) {
            when (selectedTab) {
                0 -> DashboardOverview(shop, orders)
                1 -> OrdersTab(orders, onConfirmCash = { repo.confirmCashAndQueue(it) })
                2 -> QrDisplayTab(shop)
                3 -> ProfileTab(shop) { name, phone, hours ->
                    shop?.let { repo.updateShopProfile(it.shopId, name, phone, hours) }
                }
            }
        }
    }
}

@Composable
fun LoginScreen(onSignedIn: () -> Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var err by remember { mutableStateOf("") }

    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("Pakistan QR Print Network", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text("Shop Owner & Customer Mobile Companion", style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(24.dp))
        OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email") }, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password") }, modifier = Modifier.fillMaxWidth())
        if (err.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text(err, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(16.dp))
        Button(
            onClick = {
                FirebaseAuth.getInstance().signInWithEmailAndPassword(email.trim(), password)
                    .addOnSuccessListener { onSignedIn() }
                    .addOnFailureListener { err = it.localizedMessage ?: "Sign in failed" }
            },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Sign In")
        }
    }
}

@Composable
fun DashboardOverview(shop: ShopSummary?, orders: List<OrderSummary>) {
    val totalEarnings = orders.filter { it.paymentStatus == "paid" }.sumOf { it.shopEarningsPkr }
    val pending = orders.count { it.printStatus != "Printed" && it.printStatus != "Cancelled" }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp)) {
                Text("Shop Status: ${shop?.status?.uppercase() ?: "NONE"}", fontWeight = FontWeight.Bold)
                Text("${shop?.area ?: ""}, ${shop?.city ?: ""}")
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            Card(modifier = Modifier.weight(1f)) {
                Column(Modifier.padding(16.dp)) {
                    Text("Total Orders")
                    Text("${orders.size}", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                }
            }
            Card(modifier = Modifier.weight(1f)) {
                Column(Modifier.padding(16.dp)) {
                    Text("Net Earnings")
                    Text("PKR $totalEarnings", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                }
            }
        }
        Text("Active Pending Queue: $pending", style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
fun OrdersTab(orders: List<OrderSummary>, onConfirmCash: (String) -> Unit) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        items(orders) { o ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${o.orderNumber} · PKR ${o.subtotalPkr}", fontWeight = FontWeight.Bold)
                    Text("${o.customerName} · ${o.fileName}")
                    Text("Payment: ${o.paymentStatus} · Print: ${o.printStatus}")
                    if (o.paymentStatus != "paid") {
                        Button(onClick = { onConfirmCash(o.orderId) }) {
                            Text("Confirm Cash Received")
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun QrDisplayTab(shop: ShopSummary?) {
    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center
    ) {
        if (shop == null || shop.status != "approved" || shop.qrToken.isEmpty()) {
            Text("QR Code activates once your shop is approved by Super Admin.")
        } else {
            val url = "${BuildConfig.API_BASE_URL}/q/${shop.qrToken}"
            val bmp = remember(url) { generateQrBitmap(url, 512) }
            Image(bitmap = bmp.asImageBitmap(), contentDescription = "Shop QR Code", modifier = Modifier.size(260.dp))
            Spacer(Modifier.height(16.dp))
            Text(shop.shopName, fontWeight = FontWeight.Bold)
            Text(url, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
fun ProfileTab(shop: ShopSummary?, onSave: (String, String, String) -> Unit) {
    var name by remember(shop) { mutableStateOf(shop?.shopName ?: "") }
    var phone by remember(shop) { mutableStateOf(shop?.businessPhone ?: "") }
    var hours by remember(shop) { mutableStateOf(shop?.openingHours ?: "") }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Shop Name") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Business Phone") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = hours, onValueChange = { hours = it }, label = { Text("Opening Hours") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = { onSave(name, phone, hours) }) { Text("Save Profile") }
    }
}

private fun generateQrBitmap(content: String, size: Int): Bitmap {
    val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, size, size)
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.RGB_565)
    for (x in 0 until size) {
        for (y in 0 until size) {
            bmp.setPixel(x, y, if (matrix[x, y]) AndroidColor.BLACK else AndroidColor.WHITE)
        }
    }
    return bmp
}
