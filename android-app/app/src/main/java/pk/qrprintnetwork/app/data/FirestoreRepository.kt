package pk.qrprintnetwork.app.data

import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration

data class ShopSummary(
    val shopId: String = "",
    val shopName: String = "",
    val city: String = "",
    val area: String = "",
    val status: String = "pending",
    val qrToken: String = "",
    val businessPhone: String = "",
    val openingHours: String = ""
)

data class OrderSummary(
    val orderId: String = "",
    val orderNumber: String = "",
    val customerName: String = "",
    val fileName: String = "",
    val subtotalPkr: Long = 0,
    val shopEarningsPkr: Long = 0,
    val paymentStatus: String = "unpaid",
    val printStatus: String = "Waiting for Payment"
)

class FirestoreRepository(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val db: FirebaseFirestore = FirebaseFirestore.getInstance("ai-studio-8f7dbb8c-c56d-439d-8c9e-c35524537fb7")
) {
    fun currentUid(): String? = auth.currentUser?.uid
    fun currentEmail(): String? = auth.currentUser?.email

    fun observeMyShop(ownerUid: String, onUpdate: (ShopSummary?) -> Unit): ListenerRegistration {
        return db.collection("shops")
            .whereEqualTo("ownerUid", ownerUid)
            .addSnapshotListener { snap, _ ->
                val doc = snap?.documents?.firstOrNull()
                if (doc == null) {
                    onUpdate(null)
                } else {
                    onUpdate(
                        ShopSummary(
                            shopId = doc.getString("shopId") ?: doc.id,
                            shopName = doc.getString("shopName") ?: "",
                            city = doc.getString("city") ?: "",
                            area = doc.getString("area") ?: "",
                            status = doc.getString("status") ?: "pending",
                            qrToken = doc.getString("qrToken") ?: "",
                            businessPhone = doc.getString("businessPhone") ?: "",
                            openingHours = doc.getString("openingHours") ?: ""
                        )
                    )
                }
            }
    }

    fun observeShopOrders(ownerUid: String, onUpdate: (List<OrderSummary>) -> Unit): ListenerRegistration {
        return db.collection("orders")
            .whereEqualTo("shopOwnerUid", ownerUid)
            .addSnapshotListener { snap, _ ->
                val list = snap?.documents?.map { doc ->
                    OrderSummary(
                        orderId = doc.getString("orderId") ?: doc.id,
                        orderNumber = doc.getString("orderNumber") ?: "",
                        customerName = doc.getString("customerName") ?: "",
                        fileName = doc.getString("fileName") ?: "",
                        subtotalPkr = doc.getLong("subtotalPkr") ?: 0L,
                        shopEarningsPkr = doc.getLong("shopEarningsPkr") ?: 0L,
                        paymentStatus = doc.getString("paymentStatus") ?: "unpaid",
                        printStatus = doc.getString("printStatus") ?: "Waiting for Payment"
                    )
                } ?: emptyList()
                onUpdate(list)
            }
    }

    fun confirmCashAndQueue(orderId: String) {
        db.collection("orders").document(orderId).update(
            mapOf(
                "paymentStatus" to "paid",
                "printStatus" to "Payment Verified",
                "updatedAt" to FieldValue.serverTimestamp()
            )
        )
    }

    fun updateShopProfile(shopId: String, shopName: String, phone: String, hours: String) {
        db.collection("shops").document(shopId).update(
            mapOf(
                "shopName" to shopName,
                "businessPhone" to phone,
                "openingHours" to hours,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        )
    }
}
