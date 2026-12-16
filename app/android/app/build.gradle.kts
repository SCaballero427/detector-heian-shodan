import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.example.kata"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.example.kata"  // cámbialo antes de publicarla en Google Play
        minSdk = 28
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // La app web (../web, al lado de esta carpeta android/) va dentro del APK tal cual: no se copia, así que cualquier
    // cambio en web/ entra en la siguiente compilación.
    sourceSets {
        getByName("main") {
            assets.srcDir(rootProject.file("../web"))
        }
    }

    androidResources {
        noCompress += listOf("task", "wasm")
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}
